# Database and search

## Guarded batches

- D1 has no interactive transaction, so a write of several statements is one `db.batch()`.
- A guarded batch starts with an insert into `guards` whose failed CHECK aborts it. Put `restoreGuard` first. `addedWithinBudget` puts the budget check and the count right before the insert of one Item. `groupWithinBudget` counts before the inserts of a group and checks after them.
- After a refusal, trust it and do not read the condition again, because it can have changed since. Rethrow any other error, because a batch whose answer was lost may have committed.
- Read only the innermost error. Keep Drizzle’s `paramsInErrors` off so query errors omit bound values, which can include saved content.
- A D1 batch accepts raw `db.run(sql)` statements.
- A batch that several modules write to is a set of named Changes, sent by `commit` in `src/core/library-hold/change.ts`. A Change holds its statements and the function that reads their results. `before` holds each statement that reads rows another Change writes, and every `before` runs ahead of all `writes`. Between Changes no order counts; where it does, join them with `sequence`. Inside one Change the order is its owner's.
- Read a result with `resultsOf(writes, results)` and the statement it belongs to, never by its position. A function that builds statements for another module also returns what reads their results. A statement that needs `changes()` is built together with the write it counts.

## D1 limits that shape queries

100 bound parameters a statement, 2 MB a row or string, 10,000 queries an invocation by default on Workers Paid, where a batch counts as one, 50 MB a result and 10 nested trigger levels. Bind a list that grows with the data as one JSON parameter and read it with `json_each` (`among`). drizzle binds one parameter for each value of a list, so `src/` takes `inArray` and `notInArray` from `sql-expressions.ts`, whose type takes a subquery or a list whose length the type states: written in place, or a constant `as const`. A computed list goes through `among` or `not(among(...))`.

The databases of the core tests refuse a statement over these limits, as D1 does: its size, its bound parameters, the length of a row, and the number of columns, `union` members, function arguments and `like` pattern bytes (`openMigrated`). They do not count nested triggers as D1 does, see [Trigger depth on D1](decisions-and-evidence.md#trigger-depth-on-d1). A container has no such limits. Migrations run before the limits are set, so a migration over one fails only on D1 (`d1-migrations.test.ts`).

In a D1 batch, give repeated column names an alias (`.as()`), or D1 silently collapses the columns of a self-join. The Node target refuses such a query, so its tests catch it.

## Migrations

`0000_baseline.sql` creates an empty database. It cannot convert an earlier library. An earlier ledger lacks that filename, so both runners try the first CREATE TABLE and stop because `agent_tokens` exists. Keep the old database and its files with the build that wrote them.

Open each later migration with these four statements. They refuse to run during an unfinished Restore or after the latest Restore failed with writes, end open Exports and their jobs, and empty `library_changes`.

```sql
INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
```

- `pnpm exec drizzle-kit generate --name <name>` drafts `migration.sql` and `snapshot.json` in `migrations/meta/<time>_<name>/`. Read the SQL before moving it to `migrations/` under the next four-digit number, starting with `0001_<name>.sql` after the baseline. Set `NEWEST_MIGRATION` to that filename for the Daily copy. Delete the previous snapshot folder and run `pnpm exec oxfmt migrations/meta`. Run `pnpm exec drizzle-kit generate` again and expect “No schema changes”.
- Add `STRICT` by hand to each new `CREATE TABLE`. Drizzle neither writes it nor records it in the snapshot, so generation cannot catch its absence.
- D1 applies each file whole or not at all and allows it 30 seconds.
- A rebuild of a table with AUTOINCREMENT carries over its mark in `sqlite_sequence`, or deleted ids are given out again.
- A rebuild also drops the triggers of the table, so create them again.
- Never apply a drafted rebuild of `items`. Dropping the old table cascades to its children.
- D1 refuses `ALTER TABLE ... DROP CONSTRAINT` and `ADD CONSTRAINT`, so a column that a table CHECK names can go only with a rebuild.
- SQLite's `length()` and `GLOB` stop at a NUL, so a migration that checks stored text measures a copy with the NULs replaced. `replace` with `char(0)` changes nothing and `substr` ends at the NUL, so the prompt of a Digest takes a text with a NUL whole (`digest-input.ts`) and drops the NULs in code.
- Give a column a DEFAULT only when an insert leaves it out. Otherwise the database accepts a row that forgot the value.

## Deploying beside the previous release

On Cloudflare the previous Worker serves the migrated database until the new one takes traffic. A dropped or renamed table, a new NOT NULL column with no default and a new foreign key break its writes in that window. Until v1.0.0 a migration need not avoid that: it counts as a short downtime.

## Search

- An Item matches when every typed word starts a word in one of its parts, and the words may stand in different parts. On the Highlights page one Note, or one quote with the note on it, holds them all. A term of one code point matches a whole token only, because a one-letter prefix scans much of the index.
- The filters apply before the best matches are chosen. The other way round, a filter on one website kept 2 of its 26 matches, because the other 24 were not among the 50 best of the whole library.
- `i`, `I`, `ı` and `İ` count as one letter, and a Latin letter counts as the letter without its accent, so `kiz` finds `kız` and `cafe` finds `café` on purpose. `ß` and `ss`, ligatures, fullwidth letters, `й` and `и`, `ё` and `е`, and Greek letters with and without an accent stay different letters. This is the owner's rule.
- Chinese, Japanese, Thai, Lao, Khmer and Burmese put no space between words. Each character of them is stored as its own word, and typed characters that follow each other match as a phrase.
- One folding serves the index, the typed words and the marks on the page. Stored parts keep the form they were written in, so a change to the folding, to the kinds of parts or to what `shownBodies` hides needs a rebuild of every Item ([how](#rebuilding-the-search-words)).
- The words of an Item's text are the words the Reader shows: text, code, the names of links and the descriptions of pictures. `shownBodies` leaves out the addresses and titles behind links and pictures, and puts `()` in their place, so the words on both sides stay apart. An address that the text shows stays searchable, and so does the website of the Item. A Reddit text is literal, so nothing is left out.
- `shownBodies` walks the Markdown without parsing it: once for the definitions of links, then once for the places to leave out. The parser took about 130 ms for 100 KB and more than a second for 1 MB in a Worker, and a text can be 8 MB. The walk takes about 0.1 second for 1 MB. Where it is unsure it mostly keeps the words, because a word too many is better than a word that search misses. Raw HTML is the known exception: the Reader shows Markdown inside an HTML comment or block as typed, and the index still leaves out the address of a link there.
- A text over 500 KB is indexed in parts. The walk reads the whole text, so a cut inside a link changes nothing. The cutting drops a run of 125,000 spaces or the end of a word of that length, and such a text keeps its addresses in the index.
- Only the folded words of a part leave addresses out. Its `body` keeps the Markdown, because the Cover of a text in a file is made from it. Notes, comments and Highlights are folded whole.
- A comment is searchable when the Reader shows it, up to its first 100,000 characters. A write that deletes comments, or that removes the Highlight which kept one, drops the parts too.
- A search looks for at most 8 different words. The container's SQLite holds up every other request while a search runs, and as many common words as fit in the field took about 540 ms with 4,000 Items. With the limit they take about 180 ms.
- Close matches come only when no Item holds every word. A mistyped word is compared with at most 300 stored words that start with the same letter, those with the same second letter first. An index of letter triples would need no such limit, but it made the database 80% larger and gave worse answers for a mistyped word.
- The folding runs in JavaScript, so the write that changes a text also writes its search part, body and folded copy, in the same batch.
- `node:sqlite` binds a JavaScript number as REAL, and FTS5 then ignores `rowid = ?` next to MATCH. Write `rowid = cast(? as integer)`.

### Rebuilding the search words

- The minute tick writes the words of every stored text again (`rebuildSearch`), so an update needs no migration and no Restore. It starts 15 minutes after the first tick of the new build, when no job of the build before can still write the old form.
- A step reads up to 100 Items or 500 KB of text, but always one Item, and replaces their parts in one guarded batch. That batch also moves the place, so a run that dies goes on behind the last finished step. Items up to the place have the new words, later ones may still have the old ones, and search works with both. An Item that changed since the read stops the step, and the next tick reads it again.
- The step joins the stored parts to the whole text. Only when a part has the full length, so that something may be missing behind it, does it read the text itself. When that text is gone, the old words stay.
- A tick starts no step after 20 steps or 10 seconds, because a step is 2 calls and a call to D1 takes about 150 ms. On a local D1, 451 Items with 15 MB of text took 19 steps and 2.4 seconds. The work on a long text pauses every 100,000 characters, so the container answers requests meanwhile. Only the write of the batch holds them up, about 0.2 seconds for 8 MB.
- A rebuild rests during a Restore. A Restore writes the new form itself.
- After a change of the form, raise the number in `INDEX_FORM` (`search-reindex.ts`) and the rebuild runs once more. It skips an Item whose text hides nothing, because its words were the whole text before. When a later form hides less, or folds differently, remove that skip first. An older build that serves again after a rollback writes the old form, and the newer build does not repeat a finished rebuild. Raise the number then too.

## Identity

- Ids from a Source are `text`, because X ids exceed 2^53.
- The unique index `items_id_source` looks redundant and must stay: the composite foreign keys of the thread tables need it.
- A change to a rule of `parseLink` or `catalogKey` changes the identity of stored rows. Existing duplicates stay, and a Restore refuses a key that differs from `catalogKey(name)`. `tools/case-folding/build.ts` makes the case folding table, so never edit the table by hand. Rebuild it with a newer `UNICODE_VERSION` when Node moves to a newer Unicode version than the table (`process.versions.unicode`), before a name can hold a new letter that the table does not fold.
- `parseLink` makes the stored key of an address. It keeps the part after the `#` only when that part names a page of a web app (`#/note/1`, `#!about`), and never on GitHub, X, YouTube or Reddit. An Item saved before this rule keeps its shorter key, so `capturesItem` and the Waiting links also accept the key that `keyWithoutRoute` makes. Such an Item, and one that stands under a short link of a host that was listed later, is found when exactly its own `original_url` is sent (`earlierNameOf`).
- Different keys can name one page: `http` and `https`, a final slash, the order of the query, the way a character is escaped, the phone host of Wikipedia, and the other hosts of X, Reddit and YouTube. `link-spellings.ts` holds that rule and compares nothing with a stored key by itself. `link-naming.ts` looks for the other spellings in the read that looks for the key. A pair that the rule does not know gives two Items, which is safer than one Item with the text of another page.
- Saving another spelling of a held Item changes nothing in it: no new text, Digest or fetch, and the address it is fetched from stays. The answer carries `unchanged`. Only a page sent for an Item without content fills it. The page and the fetch then get the Item's stored key (`normalized_url`) as their address, never the address that was sent, and `original_url` stays. The guard of every insert repeats the check, because the other spelling can be saved while a link is opened.
- A Highlight on a comment names the Source's comment id, not a row, so it survives a refresh. Highlights quote the projected text, so a Reader component that redraws a Markdown element writes its projection marker.

## Deleting an Item

- The delete is guarded on the library, the session, the Item revision and a deadline, because the page cannot tell whether a request without an answer ran.
- Deleting an Item raises the revision of each Item that lists it as related. The answer names those revisions in `raised`, and the web app uses them for the deletes that wait. One that ran at the same time and was refused as changed is asked once more at the raised revision. So two related Items can go within one Undo, and a change from elsewhere still stops the delete. When the first answer is lost, the second Item stays.
- Titles and Key points copied into the `inputs` of an open Grok Bot task outlive the Item. Only a withdrawal by the Daily check removes them.

## Files

- A file key names its job and the number of the claim (`jobs.claims`), and is written once.
- A finish that throws deletes nothing, because the batch may have committed.
- Deleting an Item deletes no file. The sweep collects them, because an Item restored under the same id could otherwise lose its files.
