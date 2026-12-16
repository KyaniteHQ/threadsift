# Database and search

## Drivers

Drizzle 0.45.4 has no `node:sqlite` driver, so the container reaches Node's `node:sqlite` through `drizzle-orm/sqlite-proxy`. `node:sqlite` needs no native addon in the image, unlike `better-sqlite3`.

The container opens the database with a busy timeout, because `DatabaseSync` sets none by default. Without it, a read fails at once with `database is locked` while another connection writes.

## Async and batch only

D1 has no interactive transactions, so every multi-statement write is one `db.batch()`. A batch commits or rolls back as a unit on both targets.

## Guarded batches

A batch that may commit only while a condition holds starts with an insert into `guards`. The insert fails a `CHECK` when the condition fails, and the failed check aborts the whole batch on both targets.

- A helper reads only the innermost error of the cause chain, because the message of a Drizzle wrapper holds the bound parameters.
- No helper reads the condition again after a refusal. Each D1 call is separate I/O, so another request can commit in between, and a read that finds the condition true again would turn the refusal into an error.
- A batch that holds `restoreGuard` starts with it, so a Restore hold refuses first. A write that lost a race for another reason, such as an Item that already exists, then cannot hide the hold. The Daily budget guard (`dailyBudgetGuard`) comes last, right before the Item insert, so a link that the batch itself moved is not counted.
- A helper rethrows any other error, because its outcome is unknown. A D1 batch whose answer is lost can have committed.
- The message of a failed check is `CHECK constraint failed: guards_write` on `node:sqlite`. Local D1 adds `: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_CHECK)` after the name (wrangler 4.162.0, `wrangler d1 execute DB --local --command "insert into guards (ok) values (0)"`). D1 has also reported the expression of the check instead of its name, so each pattern accepts both.
- A driver that sent a committed write batch again would report it as lost, because the batch closed its own condition. Neither target does this: D1 retries read-only queries only ([D1 retry queries](https://developers.cloudflare.com/d1/best-practices/retry-queries/)), and `node:sqlite` runs each batch once.
- The guard insert uses Drizzle's `insert(guards).select(...)`. A raw `db.run(sql)` inside a D1 batch fails in drizzle-orm 0.45.4 with `Cannot read properties of undefined (reading 'bind')`.

## Migrations

- Drizzle Kit 0.31.11 splits the commas inside an expression index into quoted column names, so the unordered-pair expression indexes stay in custom SQL.
- A database whose ledger still lists the 29 migrations that the baseline `0000_baseline.sql` replaced fails the baseline at its first `CREATE`, so each such database moves onto the baseline first ([CI, releases and rollback](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline)).
- The index `restores_one_open` is built from `OPEN_RUNS`. After a change to `OPEN_RUNS`, run `pnpm exec drizzle-kit generate`. It prints a change when the index needs a new migration.
- Each target applies a migration file whole or not at all. Wrangler 4.166.0 sends each file with its `d1_migrations` insert as one query (`buildMigrationQuery`), and D1 runs every query inside an implicit transaction ([D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)). A local run showed this on local D1 and on the container. A file must also finish within D1's 30 seconds for a query ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)).
- On Cloudflare, the previous Worker serves the migrated schema until the new Worker takes traffic. If publication fails before that, the window stays open until a later deploy succeeds. So a migration that drops a column or a trigger that the previous Worker still uses needs a deploy while no feature that uses it is running. No build older than the one that migrated a database is supported on it.
- A migration that adds a `NOT NULL` column with no default, or a foreign key, makes the previous Worker's writes to that table fail in the deploy window with `NOT NULL constraint failed` or `FOREIGN KEY constraint failed`, and their jobs retry up to `MAX_ATTEMPTS` attempts. An Export that the previous Worker finishes in the window names the new migration but holds records without the new column, so no Restore accepts it. Wait until the new Worker serves traffic before taking an Export. A migration that renames a table the previous Worker reads has the same cost. After the rename of the thread tables to `threads` and `thread_comments`, a local run of the previous build on the migrated database answered 500 for the Item list, the Reader, search and every Paste and wrote nothing, answered 200 for the Highlights page, and failed each attempt of an Export job. The container applies a migration in the one process that then serves, so it has no window.
- SQLite treats each NULL as distinct in a unique index. So `jobs_one_open_per_item_kind` accepts two open `export` jobs with no Item, and the partial unique index `exports_one_live` guards the one-live-Export rule instead. For the same reason `jobs_one_open_overview_per_topic_item` accepts two open overview jobs of one Item whose Topic was deleted. Nothing guards that case, and each such job ends without a run.
- `sqlite_sequence` has no unique key on `name`, so a Restore writes each high-water mark with an `UPDATE` of `max(seq, mark)` and an `INSERT ... SELECT` for a table with no row yet.

## Consistency constraints

- The Article word count declares its CHECK in the column type. Moving the CHECK to the table definition requires rebuilding the Items table.
- D1 refuses a statement whose trigger programs nest more than 10 levels. A table that reaches a trigger through a cascade therefore needs a run on local D1 (Trigger depth on D1 in [Decisions and evidence](decisions-and-evidence.md)).

## Search

Search finds a word as it reads. The owner approved the rule on 2026-12-15.

- A word is a run that starts with a letter or digit and goes on with letters, digits and combining marks, after every default-ignorable code point (a soft hyphen, a zero-width space, a byte order mark) is removed. Folding lower-cases it and reads `i`, `I`, `ı` and `İ` as one letter, so `kiz` also finds `kız`. An Item matches when every typed word, folded, starts a folded word of one part. A typed word of one code point matches only a whole word, because expanding a one-letter prefix can scan much of the index.
- Accents fold in the index (`café` and `cafe`, `Zürich` and `zurich`, `öğrenci` and `ogrenci`, `Việt` and `viet`). `ß` and `ss`, ligatures, fullwidth letters and `ё` and `е` stay different, and [Open items and unverified claims](open-items-and-unverified-claims.md#search) lists them as not decided.
- SQLite's `unicode61` tokenizer folds only the capitals its own table knows, reads a combining mark as a separator unless `categories` keeps it, and keeps a default-ignorable character inside a word ([FTS5 unicode61 tokenizer](https://www.sqlite.org/fts5.html#unicode61_tokenizer)). The index therefore holds a folded copy of each part, `search_parts.folded`, and tokenizes it with `unicode61 remove_diacritics 2 categories 'L* N* Co M*'`. `searchText` in `search-terms.ts` makes the folded copy, and the query folds the typed words with the same function. The fold cannot be SQL: nesting `replace()` for the 852 characters that need it fails with "Recursion limit" (2026-12-15), and D1 takes no user-defined functions.

### The folded copy is written with the part

- `search.ts` is the only module that inserts a part. Each insert binds the body and `searchText(body)`, both from one JavaScript value, in the same `db.batch()` as the write that changes what the part holds. The backfill gives a pending part its text with the same function.
- Migration 0004 guards the text. A trigger refuses an update that changes a body, empties the folded text or replaces a folded text that exists. Only an update that gives a pending part its folded text, once, goes through. The new index, `search_words`, follows the table: its triggers add a part when it has its folded text and remove it with it.
- Migration 0004 does not refuse an insert without folded text, because the previous release writes such parts while it still serves the migrated database ([Deploying beside the previous release](#deploying-beside-the-previous-release)). A later migration adds that refusal ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).
- A part whose text comes from a read the batch does not hold must not outlive a change of that text. Each writer shows how:
  - A SQL condition in the batch holds the value: the title and the post text a Paste or a refresh stores, the digest title and summary (`digestOn("current")` and `holdsTitleAndSummary`), the Note and the Highlight text (their own row is in the batch), the repository text.
  - A Digest reads the stored Tag names by key before it writes. The stored name of a Tag never changes (no statement updates `tags.name`), and the batch's guard fails when a name read differs.
  - A Tag merge writes the parts of the Items it moves before it moves the links. It writes the merged Tag into an Item's part only when that Item still holds the merged-away Tag, and its guard fails when an Item's Digest or links changed since the read.
  - A Restore reads each Item's text, Digest, Tags, Highlights and Note, and its batch fails when any of them changed since. The guard compares one signature of the Highlights and the Note (their count, highest id and total bytes, and the Note) and the repository text, so a statement binds about 10 parameters per Item and stays under D1's limit of 100 bound parameters with 6 Items ([Export, backup and restore](export-backup-and-restore.md)). The Highlight texts it writes are read one Item at a time.
  - The Daily check and the Kept comments of a Digest read the comment bodies before the batch. That window is older than this change ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).
- A comment, post text or title part over 500,000 bytes is cut into chunks of at most 125,000 UTF-16 units, the same cut as before the folded copy. A chunk ends before the last whitespace in its 125,000 units, so a word stays whole; a run of 125,000 units with no whitespace is cut where it stands, and a pair of surrogates is never split. A word counts by its first 256 UTF-16 units, in the index and in a typed query alike (`searchText` cuts both), so a copy stays small whatever the text holds, and a typed prefix still finds its word.

### Deploying beside the previous release

The Cloudflare deploy migrates D1 before it publishes the new Worker ([CI, releases and rollback](ci-releases-and-rollback.md)), and a rollback runs the previous Worker on the migrated database. The container applies a migration inside the serving process, so no older process runs beside it. Migration 0004 is therefore staged:

- It adds `search_words` beside `search_index`. The previous release keeps reading and writing `search_index` through its own triggers, which stay. The only trigger it drops is the old body-update trigger, which no release uses, because a body never changes.
- A part the previous release writes has no folded text. It is pending, and the next sweep folds it. A part the new release writes is in both indexes (the old triggers add it to `search_index` as well), so the previous release finds it after a rollback.
- While the window is open, "no part is pending" is no longer permanent: the previous release can write a pending part after a request saw none. A request with `q` then answers 503 until the sweep folds the part. The rare request that read "none pending" a moment before the previous release wrote a part can miss that part in its answer, once; the older windows in [Open items and unverified claims](open-items-and-unverified-claims.md#search) are of the same kind. A later migration closes the window: it drops `search_index` and its triggers and refuses an insert with no folded text, and from then on "none pending" holds for good.
- A previous release's Related Items job, which reads `search_index`, keeps finding every candidate, so it deletes no valid link. The new release's job defers while a part is pending.

Proof: [Open items and unverified claims](open-items-and-unverified-claims.md#search) lists what the previous release (origin/main) and this release did on one database in both orders, and what stays unverified on a deployed D1.

### Rows from before 0004

- A part stored before migration 0004, and a part the previous release writes after it, has no folded text. A request with `q` reads `exists (select 1 from search_parts where folded is null)` once, before it reads the index, and has no check afterwards. Once no previous release runs, the pending set can only shrink, so "none pending" stays true after the request saw it.
- While one is pending, a request with `q` (the Item list, the Highlights page, the MCP `search` tool) answers 503 with `code: "search-indexing"` and `Retry-After: 60`, and the Related Items job defers by 60 seconds without counting an attempt and without writing, also for an Item with no search terms. A Related job that read an unfinished index would delete links, because it reads an empty answer as "nothing matches". A request with no word in `q` is not held.
- The sweep folds them (`indexInBackground`), and so does the demo tick. A slice is at most 500,000 bytes of bodies and 1,000 parts: one read of ids and sizes, one read of bodies, and one `UPDATE ... FROM json_each(?)` that sets the folded text of every part of the slice that is still pending. A sweep runs at most 49 slices, 147 queries at most (measured 147 on 2026-12-16), under the 1,000 queries that D1 allows a Worker invocation on the Paid plan ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). A library of 100,362 parts and 44.9 MB took 5 sweeps (the 49-slice limit is a ceiling, not the usual size of one) and 3.5 s in all on the container. The sweep skips the stage while a Restore holds the library. A sweep starts at most a minute after the previous one on the Worker (cron) and 30 seconds after it on the container (`TICK_SPACING_MS`), so search answers 503 for a library of this size for about that long beyond the sweeps themselves.
- A pending part over 500,000 bytes can only be a title (a title was one part before). The sweep replaces it with the chunks that a Paste would write for the same title, in one batch that inserts the chunks only while the pending part exists and then deletes it, so a library upgraded from the previous release and a fresh one hold the same parts.
- A failed write leaves its slice pending, throws, and the next sweep tries again. Nothing is skipped or blanked after a number of tries, so a part that keeps failing keeps search at 503 and shows in the logs.

### Row size

D1 refuses a string or row over 2,000,000 bytes ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). A folded copy is larger than its body only for U+023A and U+023E, which become 3-byte letters (measured 2026-12-15 over every code point: the largest ratio is 1.5, 2 bytes to 3), and it drops default-ignorable code points and everything between words but a space. A part over 500,000 bytes is chunked, so a part is at most 500,000 bytes, its folded copy at most 750,000, and the row at most 1,250,000. A title of 959,999 bytes of `Ⱥ` words became 6 parts with a largest row of 437,499 bytes (measured 2026-12-16, the Paste path and the sweep give the same parts).

A comment part over 100,000 bytes is bound as its own value. The others travel as one JSON array; an element of at most 100,000 bytes escapes to at most 600,000 bytes (a control character becomes 6), so an array stays under the 1,500,000-byte budget.

### Other limits

- A `PART_GROUPS` group does not make its rewrite insert the kind. The rewrite that reads a new group still needs its own insert.
- Run `INSERT INTO search_words(search_words, rank) VALUES ('integrity-check', 1)` to check the FTS5 external-content table. Until the later migration drops it, run the same on `search_index`.
- `q` allows 200 code points. A word counts by its first 256 UTF-16 units, so only a word of astral letters is compared by fewer letters than the query holds.

## Large text

Two limits, which are a design choice, keep every value and statement below D1's 2,000,000 bytes per string or row ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)):

- A title, author, subreddit, comment id, comment author or parent id over 4,096 bytes is refused. That is far above any real username, subreddit or title.
- A comment whose stored row, as JSON with its escapes, is over 1,499,998 bytes is refused. That is the 1,500,000-byte statement budget less the array brackets, which leaves 500,000 bytes for the statement's own text under 2,000,000. A body of 300,000 control characters passes the body limit and fails the row limit, because each escapes to 6 bytes.

## D1 limits that shape queries

100 bound parameters per statement, 1,000 queries per invocation on the paid plan, 2 MB per row, and 50 MB per query result ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). A list whose length the data decides is bound as one JSON parameter and expanded with `json_each`, and large reads page by key.

## Duplicate column names

A `db.batch` select that joins one table twice, or two tables that share a column name, must name each repeated column with `sql<T>`...`.as("name")`, as `lostPage` does. On `wrangler dev --local` 4.158.0 the unnamed query returned `from.id` as the Tag's name and `into` as `{}`, because the D1 driver reads each row as an object and the repeated `id` and `name` keys collapse. `node:sqlite` reads rows by position and returned the right values, so the core tests cannot show this.

## Numbers

D1 returns numbers as JavaScript numbers, so an integer above 2^53 loses precision ([D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)). X post ids are above that, so every id that comes from a Source is `text`.

## Files

- `put` takes a byte array, because R2 needs a known length for a streamed `put`.
- The app stores images as fetched and never resizes them. Resizing would need two image paths, an Images binding on Cloudflare and a native library in the container, for a feature v1 does not have.
- Listing 4,500 files in 1,500 Item folders in pages of 100, the page size of `cleanFiles`, takes 0.16 to 0.19 s on the container (3 runs on the owner's workstation, 2026-11-13).
- The container trusts that no other local process swaps the store's folders while the app runs, because the check and the open of a parent folder are two steps.
- A file key is never written twice, because each key names its job and attempt. So a requeue that keeps the attempt number must come before any file write. That is why a Digest job, which writes no file, is the only kind that starts its attempt count again, and why the input of an `x_verify` job never moves after its first claim.
- Only the guarded finishing batch sets `post_text_key`, so a file that stops being protected never becomes protected again.
- After a rejected finish, a runner deletes only the unnamed files of its own attempt. The container runs 4 jobs at once, and a runner that was taken over can still be inside its attempt. A finish that throws deletes nothing, because its batch may have committed.
- `cleanFiles` deletes only the key kinds it knows (`isSweptKey`). So after a rollback, an older release keeps the files of a kind a newer release added.
- No table of pending files exists. Each key names its attempt, and the listing also finds files whose writer crashed before any database write.
- A delete that keeps failing retries from the same cursor on every sweep, with no limit.
- Deleting an Item deletes no file, and the file sweep deletes the files that no row names. Each sweep lists one page of 100 keys under `items/` from its saved cursor. A sweep runs at most every 30 seconds, from the Worker's cron every minute and the container's tick every 60 seconds. Before each delete it checks whether a Restore holds the library, and it skips the delete when one does. A Restore that takes the library between that check and the delete is the open window of a stalled sweep that [Cancel and resume](export-backup-and-restore.md#cancel-and-resume) records. So the files of a deleted Item can stay for about one minute per 100 keys under `items/`, about 45 minutes for the 4,500 files above. The core tests show it on the Node file store, and a local Worker run (`wrangler dev --local`, 2026-12-13) showed the cron sweep deleting such a file from local R2.
