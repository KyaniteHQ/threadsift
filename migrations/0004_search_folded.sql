ALTER TABLE `search_parts` ADD `folded` text;--> statement-breakpoint
CREATE INDEX `search_parts_pending` ON `search_parts` (`id`) WHERE "search_parts"."folded" is null;--> statement-breakpoint
CREATE VIRTUAL TABLE `search_words` USING fts5(
	folded,
	content = 'search_parts',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2 categories ''L* N* Co M*'''
);--> statement-breakpoint
DROP TRIGGER `search_parts_update`;--> statement-breakpoint
CREATE TRIGGER `search_parts_write_once` BEFORE UPDATE OF `body`, `folded` ON `search_parts` WHEN new.`body` IS NOT old.`body` OR new.`folded` IS NULL OR old.`folded` IS NOT NULL BEGIN
	SELECT RAISE(ABORT, 'search_parts: a body never changes, and only a part with no folded text gets it, once');
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_words_insert` AFTER INSERT ON `search_parts` WHEN new.`folded` IS NOT NULL BEGIN
	INSERT INTO `search_words`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_words_fold` AFTER UPDATE OF `folded` ON `search_parts` BEGIN
	INSERT INTO `search_words`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;--> statement-breakpoint
CREATE TRIGGER `search_parts_words_delete` AFTER DELETE ON `search_parts` WHEN old.`folded` IS NOT NULL BEGIN
	INSERT INTO `search_words`(`search_words`, rowid, `folded`) VALUES ('delete', old.id, old.`folded`);
END;
