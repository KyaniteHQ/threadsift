ALTER TABLE `search_parts` ADD `folded` text;--> statement-breakpoint
CREATE INDEX `search_parts_pending` ON `search_parts` (`id`) WHERE "search_parts"."folded" is null;--> statement-breakpoint
DROP TRIGGER `search_parts_delete`;--> statement-breakpoint
DROP TRIGGER `search_parts_insert`;--> statement-breakpoint
DROP TRIGGER `search_parts_update`;--> statement-breakpoint
DROP TABLE `search_index`;--> statement-breakpoint
CREATE VIRTUAL TABLE `search_index` USING fts5(
	folded,
	content = 'search_parts',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2 categories ''L* N* Co M*'''
);--> statement-breakpoint
CREATE TRIGGER `search_parts_folded_required` BEFORE INSERT ON `search_parts` WHEN new.`folded` IS NULL BEGIN
	SELECT RAISE(ABORT, 'search_parts: a part is written with its folded text');
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_write_once` BEFORE UPDATE OF `body`, `folded` ON `search_parts` WHEN new.`body` IS NOT old.`body` OR new.`folded` IS NULL OR old.`folded` IS NOT NULL BEGIN
	SELECT RAISE(ABORT, 'search_parts: a body never changes, and only a part with no folded text gets it, once');
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_insert` AFTER INSERT ON `search_parts` BEGIN
	INSERT INTO `search_index`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_fold` AFTER UPDATE OF `folded` ON `search_parts` BEGIN
	INSERT INTO `search_index`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_delete` AFTER DELETE ON `search_parts` WHEN old.`folded` IS NOT NULL BEGIN
	INSERT INTO `search_index`(`search_index`, rowid, `folded`) VALUES ('delete', old.id, old.`folded`);
END;
