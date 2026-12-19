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

- `migrations/meta` holds only the newest schema snapshot and `_journal.json`. `drizzle-kit generate` writes a snapshot for each new migration and reads only the newest one, so delete the previous snapshot in the same change. On 2026-12-19, with Drizzle Kit 0.31.11 and only the `0025` snapshot present, `pnpm exec drizzle-kit generate` printed "No schema changes" and `pnpm exec drizzle-kit check` passed.
- Drizzle Kit 0.31.11 splits the commas inside an expression index into quoted column names, so the unordered-pair expression indexes stay in custom SQL.
- A database whose ledger still lists the 29 migrations that the baseline `0000_baseline.sql` replaced fails the baseline at its first `CREATE`, so each such database moves onto the baseline first ([CI, releases and rollback](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline)).
- The index `restores_one_open` is built from `OPEN_RESTORE_STATES`. After a change to `OPEN_RESTORE_STATES`, run `pnpm exec drizzle-kit generate`. It prints a change when the index needs a new migration.
- Each target applies a migration file whole or not at all. Wrangler 4.166.0 sends each file with its `d1_migrations` insert as one query (`buildMigrationQuery`), and D1 runs every query inside an implicit transaction ([D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)). A local run showed this on local D1 and on the container. A file must also finish within D1's 30 seconds for a query ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)).
- On Cloudflare, the previous Worker serves the migrated schema until the new Worker takes traffic. If publication fails before that, the window stays open until a later deploy succeeds. So a migration that drops a column or a trigger that the previous Worker still uses needs a deploy while no feature that uses it is running. No build older than the one that migrated a database is supported on it.
- A migration that adds a `NOT NULL` column with no default, or a foreign key, makes the previous Worker's writes to that table fail in the deploy window with `NOT NULL constraint failed` or `FOREIGN KEY constraint failed`, and their jobs retry up to `MAX_ATTEMPTS` attempts. An Export that the previous Worker finishes in the window names the new migration but holds records without the new column, so no Restore accepts it. Wait until the new Worker serves traffic before taking an Export. A migration that renames a table the previous Worker reads has the same cost. After the rename of the thread tables to `threads` and `thread_comments`, a local run of the previous build on the migrated database answered 500 for the Item list, the Reader, search and every Paste and wrote nothing, answered 200 for the Highlights page, and failed each attempt of an Export job. The container applies a migration in the one process that then serves, so it has no window.
- Every table of `BACKUP_TABLES`, and `jobs` and `pending_pages`, has three triggers that log its changed keys while an Export runs ([Changes while an Export runs](export-backup-and-restore.md#changes-while-an-export-runs)). SQLite drops a table's triggers with the table ([DROP TABLE](https://www.sqlite.org/lang_droptable.html)), and Drizzle Kit knows no trigger. So a migration that adds one of these tables, rebuilds one, or changes the key of one ends with the output of `node tools/library-change-triggers.ts <table>`, after a `DROP TRIGGER` for each trigger that still exists. `items` and nine tables that hold a part of an Item also have the triggers that raise the Item's row in `item_revisions` ([Item revision](decisions-and-evidence.md#item-revision)), and the tool prints those of a named table too. `test/library-change-triggers.test.ts` fails when the database's triggers of either kind differ from the generated ones.
- SQLite's `length()` counts the characters of a text before its first NUL character ([Core functions](https://www.sqlite.org/lang_corefunc.html#length)), and `GLOB` reads no further. Zod counts every code point of a text. A migration that decides in SQL whether a stored text passes a Zod schema therefore measures a copy of the text that holds another character in place of each NUL, as the `WHERE` clauses of 0011 and 0015 do. On 2026-12-19, on `node:sqlite` (SQLite 3.54.1) and on local D1 (Wrangler 4.173.1), `length()` of a Key point that starts with a NUL was 0, and the copy had the length that Zod counts. `trim()`, `lower()`, `json_extract()` and `json_group_array()` keep the NUL, so the stored value needs no copy.
- A copy of the rows into a new `AUTOINCREMENT` table leaves that table's counter in `sqlite_sequence` at the largest copied id, so the id of a deleted row would be issued again ([SQLite Autoincrement](https://www.sqlite.org/autoinc.html)). On 2026-12-19, on `node:sqlite` and on local D1, a table that had issued ids 1 and 9 and deleted row 9 came out of such a copy with a counter of 1. A migration that rebuilds one of these tables therefore writes the greater of the old counter and the new one before it drops the old table, as 0021 does for `media`.
- `sqlite_sequence` has no unique key on `name`, so a Restore writes each high-water mark with an `UPDATE` of `max(seq, mark)` and an `INSERT ... SELECT` for a table with no row yet.

## Consistency constraints

- Five columns declare their CHECK in the column type: `items.article_words`, `items.digest_marker`, `items.reading_progress`, `items.resurfaced_on` and `jobs.attempt_supplied`. Moving one of these CHECKs to the table definition requires rebuilding its table.
- D1 refuses a statement whose trigger programs nest more than 10 levels. A table that reaches a trigger through a cascade therefore needs a run on local D1 (Trigger depth on D1 in [Decisions and evidence](decisions-and-evidence.md)).

## Search

Search finds a word as it reads. The owner approved the rule on 2026-12-15.

- A word is a run that starts with a letter or digit and goes on with letters, digits and combining marks, after every default-ignorable code point (a soft hyphen, a zero-width space, a byte order mark) is removed. Folding lower-cases it and reads `i`, `I`, `ı` and `İ` as one letter, so `kiz` also finds `kız`. `I`, `i` or `ı` followed by U+0307 (the decomposed forms of `İ`, and `ı` and the dot, which upper-case to `I` and the dot) fold the same way, so the one-code-point decision sees one letter however the capital is spelled ([SpecialCasing.txt](https://www.unicode.org/Public/UCD/latest/ucd/SpecialCasing.txt) lower-cases U+0130 to `i` and U+0307; `UnicodeData.txt` decomposes it to `I` and U+0307). The tokenizer drops U+0307, so the index holds the same tokens for text stored before this fold and no rewrite is needed (2026-12-16). An Item matches when every typed word, folded, starts a folded word of one part. A typed word of one code point matches only a whole word, because expanding a one-letter prefix can scan much of the index.
- Accents fold in the index (`café` and `cafe`, `Zürich` and `zurich`, `öğrenci` and `ogrenci`, `Việt` and `viet`). `ß` and `ss`, ligatures, fullwidth letters and `ё` and `е` stay different, and [Open items and unverified claims](open-items-and-unverified-claims.md#search) lists them as not decided.
- The nine small Cyrillic letters U+1C80 to U+1C88 stay different from the letters their capitals fold to (`ᲀ` upper-cases to `В`), and so does U+0149 (`ŉ`), which upper-cases to `ʼN`. A search typed `ᲀ` finds the Items that hold `ᲀ`, and the same search in capitals finds the Items that hold `в`.
- SQLite's `unicode61` tokenizer folds only the capitals its own table knows, reads a combining mark as a separator unless `categories` keeps it, and keeps a default-ignorable character inside a word ([FTS5 unicode61 tokenizer](https://www.sqlite.org/fts5.html#unicode61_tokenizer)). The index therefore holds a folded copy of each part, `search_parts.folded`, and tokenizes it with `unicode61 remove_diacritics 2 categories 'L* N* Co M*'`. `searchText` in `search-terms.ts` makes the folded copy, and the query folds the typed words with the same function. The fold cannot be SQL: nesting `replace()` for the 852 characters that need it fails with "Recursion limit" (2026-12-15), and D1 takes no user-defined functions.

### The folded copy is written with the part

- `search.ts` and `search-highlights.ts` insert parts. Each insert binds the body and its folded text, both from one JavaScript value, in the same `db.batch()` as the write that changes what the part holds. `partFolded` (`search-chunks.ts`) makes the folded text: `searchText(body)`, except for a Highlight or a Note of more than 750,000 bytes, whose folded text is empty. The backfill gives a pending part its text with the same function.
- Migration 0004 guards the text. A trigger refuses an update that changes a body, sets the folded text to SQL `NULL` or replaces a folded text that exists. An empty string counts as a folded text, and the empty one that `partFolded` gives an oversized Highlight or Note is permitted on purpose. Only an update that gives a pending part its folded text, once, goes through. The new index, `search_words`, follows the table: its triggers add a part when it has its folded text and remove it with it.
- Migration 0004 does not refuse an insert without folded text, because the previous release writes such parts while it still serves the migrated database ([Deploying beside the previous release](#deploying-beside-the-previous-release)). A later migration adds that refusal ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).
- A part whose text comes from a read the batch does not hold must not outlive a change of that text. Each writer shows how:
  - A SQL condition in the batch holds the value: the title and the post text a Paste or a refresh stores, the digest title and summary (`digestOn("current")`), the Note and the Highlight text (their own row is in the batch), the repository text.
  - A Digest reads the stored Tag names by key before it writes. The stored name of a Tag never changes (no statement updates `tags.name`), and the batch's guard fails when a name read differs.
  - A Tag merge writes the parts of the Items it moves before it moves the links. It writes the merged Tag into an Item's part only when that Item still holds the merged-away Tag, and its guard fails when an Item's Tag links changed since the read.
  - A Restore reads each Item's text, Digest, Tags, Highlights and Note, and its batch fails when any of them changed since. The guard compares one signature of the Highlights (their count, highest id and total bytes), one of the Tags (their count, the sum of the low 24 bits of their ids, the sum of the rest of each id and the total bytes of their names; a sum of whole ids can pass SQLite's 64-bit integer for an edited archive that links 32,769 Tags with ids near 2^48 to one Item) and the Note and repository values, and neither a Highlight text nor a Tag name travels with it. A Restore refuses a Note over 10,000 code points, a repository description over 10,000 code points and topics over 100,000 bytes, so the Note adds at most 60,000 bytes to its signature value (10,000 code points of at most 6 escaped bytes each) and the repository description at most 60,000 and the topics at most 100,000 to theirs, each plus a few dozen bytes of JSON punctuation (and, for the Note, the three Highlight numbers). Measured on 2026-12-16 with 10,000 control characters: 60,010 bytes for a Note and no Highlight, 60,016 with one Highlight, 159,009 and 160,005 for a repository. A Note of 1,000,000 double quotes made a 2,000,010-byte value, over D1's bound. A guard statement binds 10 parameters per Item and 7 more, 67 for the 6 Items that `RESTORE_INDEX_ITEMS` allows, under D1's limit of 100 bound parameters ([Export, backup and restore](export-backup-and-restore.md)). The Highlight texts it writes are read one Item at a time.
  - The Daily check and the Kept comments of a Digest read the comment bodies before the batch. That window is older than this change ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).

### Bounds of a part

D1 refuses a string or row over 2,000,000 bytes ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). A row of `search_parts` holds the body and the folded text, and the folded text is at most 1.5 times the body in bytes. Measured over every code point on 2026-12-15, only U+023A and U+023E grow, from 2 bytes to 3. The folded text also drops each default-ignorable character and keeps one space between words. Each representation has its own bound; a single largest row seen in a fixture is not one:

| Representation | Body | Row (body and folded text) |
|---|---|---|
| A whole part (every kind but a Highlight and a Note, up to `CHUNK_TRIGGER_BYTES`) | at most 500,000 bytes | at most 1,250,000 bytes |
| A chunk of a longer body, cut at most 125,000 UTF-16 units | at most 375,000 bytes | at most 937,500 bytes |
| A Highlight or a Note with a supported size (at most 750,000 bytes, `HIGHLIGHT_EXACT_BYTES`) | at most 750,000 bytes | at most 1,875,000 bytes |
| A Highlight or a Note over 750,000 bytes (only an older Restore wrote one) | the original body | the original body and an empty folded text |

The cut keeps a pair of surrogates together. The same function cuts a body at write time, in a Restore and in the backfill, so a part that the current code writes has one shape however it came to be.

| Kind | What bounds it in ordinary use | Stored as |
|---|---|---|
| `title` | A supplied page of at most 1,000,000 bytes (`PAGE_BYTES`). | Whole, or in chunks cut before the word that crosses the limit. |
| `post-text`, `comment` | 1,000,000 bytes a text (`INLINE_TEXT_BYTES`). | Whole, or in chunks cut before the word that crosses the limit. A chunk that the previous release stored was cut at the last whitespace, and it stays until the Item's post text or comments are written again ([Open items and unverified claims](open-items-and-unverified-claims.md#search)). |
| `digest-title`, `tags` | 240 characters a title or Tag name, 3 Tags (`SHORT_TEXT_MAX`, `DIGEST_TAGS_MAX`). | Whole, or in chunks cut before a word. |
| `summary` | 1,200 characters (`digest-text.ts`). | Whole, or in chunks cut before a word. |
| `note` | 10,000 code points (`NOTE_MAX_CODE_POINTS`), and a Restore refuses a longer one. | One part, never in chunks, because the Highlights page needs every word of a query in one part. A Note that an earlier Restore stored over 750,000 bytes keeps its part with an empty folded text, so the Highlights page does not find it; one between 500,000 and 750,000 bytes is whole and found. |
| `repository` | No limit of the app; the GitHub description and topics as GitHub returns them. | Whole, or in chunks cut before a word. |
| `highlight` | The 64 KiB request body (`BODY_LIMIT_BYTES`). | One part for each Highlight, because the unique index `search_parts_highlight` allows one part to name a Highlight. A Restore refuses a quote over 750,000 bytes (`HIGHLIGHT_EXACT_BYTES`), so the row stays under 1,875,000 bytes. A quote that an earlier Restore stored over that size keeps its part and its link to the Highlight, and its folded text is empty, so the Item list and the Highlights page do not find it. |

A cut before a word means that the word that crosses 125,000 units starts the next chunk, whatever characters sit inside it. `WORD_RUN` finds the words that `searchText` reads. A word starts at a letter or digit that is not default-ignorable (U+3164 is a letter and is default-ignorable, so the fold removes it and it never starts a word), and it goes on through letters, digits, combining marks and default-ignorable characters, because the fold removes those before it reads the word. A chunk can hold no word at all, such as a run of punctuation, and then its folded text is empty. The limit counts UTF-16 units of the stored text, before the fold removes anything.

A word whose run is longer than 125,000 units, default-ignorable characters included, cannot move to the next chunk. The chunk holds the word without its default-ignorable characters, cut at 125,000 units (124,999 when a surrogate pair would split), and the rest of the word is not indexed. The next chunk starts after the word, so no chunk starts with a false word made of a tail. The prefix is measured after the removal, so invisible characters do not use it up: a letter, 124,999 zero-width spaces and `yellow` stay one word, `xyellow`. The word stays searchable by its start, as every word does, and FTS5 tells tokens apart by their first 32,768 bytes only (below), so the kept prefix is enough for any query of at most 800 bytes. A run of letters with no break, such as a long stretch of Chinese text without punctuation, is one word by this rule and is cut the same way. The stored body of such a chunk lacks the word's default-ignorable characters. One case stays open, listed in [Open items and unverified claims](open-items-and-unverified-claims.md#search): combining marks count toward the prefix, although the tokenizer drops the diacritics among them.

No code compares the chunks of a stored part with the chunks that a write makes. A Restore writes each Item's parts again from its records, the sweep folds a stored chunk as it is and cuts only a pending body over 500,000 bytes, and the upgrade rehearsal counts parts. A post text or comment chunk that the previous release stored keeps its cut at the last whitespace until the Item's post text or comments are written again.

A comment part over 100,000 bytes is bound as its own value. The others travel as one JSON array; an element of at most 100,000 bytes escapes to at most 600,000 bytes (a control character becomes 6), so an array stays under the 1,500,000-byte budget.

FTS5 compares the first 32,768 bytes of a token: on SQLite 3.54.1 two tokens that agree in their first 32,768 characters match each other. A query holds at most 200 code points, 800 bytes, so FTS5 compares every permitted query in full.

### Deploying beside the previous release

The Cloudflare deploy migrates D1 before it publishes the new Worker ([CI, releases and rollback](ci-releases-and-rollback.md)), and a rollback runs the previous Worker on the migrated database. The container applies a migration inside the serving process, so no older process runs beside it. Migration 0004 is therefore staged:

- It adds `search_words` beside `search_index`. The previous release keeps reading and writing `search_index` through its own triggers, which stay. The only trigger it drops is the old body-update trigger, which no release uses, because a body never changes.
- A part the previous release writes has no folded text. It is pending, and the next sweep folds it. A part the new release writes is in both indexes (the old triggers add it to `search_index` as well), so the previous release finds it after a rollback.
- While the window is open, "no part is pending" is no longer permanent: the previous release can write a pending part after a request saw none. A request with `q` then answers 503 until the sweep folds the part. A later migration closes the window: it drops `search_index` and its triggers and refuses an insert with no folded text, and from then on "none pending" holds for good.
- Every read that matches words is one `db.batch()` that starts with the pending flag ([Reading a page from one snapshot](#reading-a-page-from-one-snapshot)), so the flag and the matches come from one database snapshot. The MCP `search` tool reads the same page as the Item list. When the snapshot holds a pending part, the read throws its answer away: the Related job defers without a write, and the list, the Highlights page and the tool answer "search is indexing" (503 `search-indexing` with `Retry-After: 60`, a tool error for MCP). A read that checked the flag first and the matches after would see an incomplete index whenever the previous release replaced a part in between (a Tag merge does). The run on one database, with a Tag merge of the previous release between the check and the read, gave 0 of 55 matching Items and no next cursor for the first page, and 53 of 55 for a traversal, because the missing Items were newer than the cursor; the Related job would take the empty answer for "nothing matches" and delete a valid link.
- After a rollback, the previous release's Related Items job searches `search_index` by the previous rule. A link that only the new rule found (`cooperate` against a title with a soft hyphen) is not a candidate for it, and it deletes that link when it picks for the source Item. The new release weighs it again only when it next picks for that Item. This is the cost of running the previous release, and it also applies to a previous Worker that serves while a deploy runs.

Proof: [Open items and unverified claims](open-items-and-unverified-claims.md#search) lists what the previous release (origin/main) and this release did on one database in both orders, and what stays unverified on a deployed D1.

### Rows from before 0004

- A part stored before migration 0004, and a part the previous release writes after it, has no folded text. A request with `q` reads `exists (select 1 from search_parts where folded is null)` in the same `db.batch()` as the read of the matches. Once no previous release runs, the pending set can only shrink, so "none pending" stays true for good.
- While one is pending, a request with `q` (the Item list, the Highlights page, the MCP `search` tool) answers 503 with `code: "search-indexing"` and `Retry-After: 60`, and the Related Items job defers by 60 seconds without counting an attempt and without writing, also for an Item with no search terms. A request with no word in `q` is not held.
- The sweep folds them (`indexInBackground`), and so does the demo tick. A slice reads at most 1,000 pending parts and takes parts while their bodies total at most 500,000 bytes; it takes the first part whatever its size. A slice is one read of ids and sizes, one read of bodies, and one `UPDATE ... FROM json_each(?)` that sets the folded text of every part of the slice that is still pending. A sweep runs at most 49 slices, so at most 49,000 parts and 147 database calls (a `db.batch()` is one call on D1; measured 147 on 2026-12-16 with 49 slices of whole parts, and again with 49 oversized titles), under the 1,000 queries that D1 allows a Worker invocation on the Paid plan ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). When every slice fits its 500,000 bytes, a sweep takes at most 24.5 MB of bodies. A slice takes its first part whatever its size, so 49 titles of 505,003 bytes were folded in one sweep, 24,745,147 bytes (measured 2026-12-16). The sweep skips the stage while a Restore holds the library.
- A library of 100,362 parts and 44.9 MB took 5 sweeps, 3.9 s in all on the container. That is one measurement, not a bound. With every slice within its budget, a sweep takes at most 49,000 parts and 24.5 MB, so 100,000 parts of 2,000 bytes (200 MB) need at least 9 sweeps.
- A sweep starts about once a minute: the Worker's cron runs every minute, and the container's job loop ticks every 60 seconds (`TICK_MS`) and skips a tick while one runs. The first tick comes 60 seconds after the container starts, because the start only wakes the job loop and runs no sweep, so a library with one pending part waits about a minute too. `TICK_SPACING_MS` (30 seconds) is a floor between two sweeps, not their rhythm. Search therefore answers 503 for about a minute for each sweep that the library needs, about 5 minutes for the 5-sweep example above.
- A pending part of a kind that is cut (every kind but a Highlight and a Note) over 500,000 bytes is replaced by the chunks that a write would make: one batch inserts the chunks only while the pending part exists and then deletes it. A pending Highlight or Note part keeps its row, because a Highlight names it and the Highlights page needs a Note in one part. It gets its folded text when its body is at most 750,000 bytes and an empty one above that.
- A failed write leaves its slice pending, throws, and the next sweep tries again. Nothing is skipped or blanked after a number of tries, so a part that keeps failing keeps search at 503 and shows in the logs.

### Reading a page from one snapshot

The Item list and the Highlights page each read their pending flag, their page and every count in one `db.batch()` (`searchSnapshot`), and so does the Related Items job's candidate read for its ids. A batch is one SQLite transaction on both targets, so the page, the word predicate, the pending flag and the counts come from one database state: the container runs the statements of a batch in a transaction (`batchTo`), and D1 "runs the statements in order in one SQLite transaction and commits them together" ([D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)). Two reads can see two states. A Tag merge or a Note save that commits between a read of the matching ids and a read of the page gives a page that matched in no state, and counts that no state held. Two reads stay outside the batch: the stored address that a `url` filter resolves comes first, and the Related Items job ranks its candidates in one read and reads their Digests in another. The job reads the candidates again when a selected candidate has no Digest, and a Digest that was replaced in between can still pass ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).

- The word predicate is a subquery, and every statement that needs it holds its own copy: the page query and the Source, Topic and Tag counts of the Item list, and the page query and the counts of the Highlights page. A batch has no table that its statements share on D1. The predicate binds 2 values (the JSON list of terms and their number) however many words `q` holds, so a statement binds at most 30 values against D1's limit of 100: `q`, a Source, a Topic, a Tag, a short-link `url` and a dated `posted-newest` cursor together. The largest statement in the table below binds 25.
- A page after a cursor is one batch too. Under `posted-newest` after a dated cursor, the dated read and the undated read are two statements of that batch, so an Item whose posted date changes between them is not in both.
- A page with no word in `q` reads no pending flag and no full-text index. Its first page is 7 statements for the Item list and 8 for the Highlights page, as before.
- A cursor names a position and not a snapshot, so two requests can see two states.

Measured on 2026-12-16 on the container target (`node:sqlite`), on a library of 4,000 Items, 22,002 search parts, 1,001 Notes and 1,001 Highlights, with `library` in 2,000 Items and `quokka` in 10. The machine ran other jobs (load average 9 to 22), so each time is the fastest of 63 requests, 21 in each of 3 rounds that alternated the two trees. A request makes one more database call for the session. The Highlights page held `orchard` in 500 Notes and 500 Highlights and `quince` in 5 of each.

| Request | Database calls | Statements in batches | Most values in one statement | Fastest request |
|---|---|---|---|---|
| Items, `q=library` | 3, then 2 | 9, then 8 | 22, then 23 | 61.6 ms, then 69.5 ms |
| Items, `q=quokka` | 3, then 2 | 9, then 8 | 22, then 23 | 4.7 ms, then 5.3 ms |
| Items, `q=library&tag=tag3` | 3, then 2 | 9, then 8 | 23, then 24 | 20.1 ms, then 25.6 ms |
| Items, `q=library`, a Topic and a Source | 3, then 2 | 9, then 8 | 24, then 25 | 26.5 ms, then 35.5 ms |
| Items, `q=library`, a cursor | 2, then 2 | 2, then 2 | 25, then 25 | 57.4 ms, then 56.9 ms |
| Items, `q=library`, `posted-newest`, a dated cursor | 2, then 2 | 2, then 3 | 25, then 25 | 21.4 ms, then 26.2 ms |
| Items, no `q` | 2, then 2 | 7, then 7 | 21, then 21 | 15.5 ms, then 16.5 ms |
| Highlights, `q=orchard` | 3, then 2 | 10, then 9 | 3, then 3 | 222.3 ms, then 218.8 ms |
| Highlights, `q=quince` | 3, then 2 | 10, then 9 | 3, then 3 | 15.2 ms, then 15.4 ms |
| Highlights, `q=orchard`, a cursor | 3, then 2 | 2, then 2 | not counted, then 6 | 2.2 ms, then 2.4 ms |

The first page of a common word costs 8 ms more, which is the 3 added evaluations of the full-text subquery at about 3 ms each (`select count(*) from items where id in (<subquery>)` took 2.7 ms on the same library). The Highlights page, whose count queries already repeated its entry predicates, costs the same. Time on a deployed D1 is not measured.

### Other limits

- A `PART_GROUPS` group does not make its rewrite insert the kind. The rewrite that reads a new group still needs its own insert.
- Run `INSERT INTO search_words(search_words, rank) VALUES ('integrity-check', 1)` to check the FTS5 external-content table. While parts are pending, the check reports the pending rows as missing. Until the later migration drops `search_index`, run the same on `search_index`.
- `q` allows 200 code points (zod's `max` counts code points, `SEARCH_MAX`).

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
- The attempt in a stored picture's key is also in the picture's route inside the Markdown, so `withoutImageAttempts` strips it before two texts are compared, and a refresh of unchanged content still counts as unchanged. A key named after the picture's content would give up the guard that protects a running attempt's files from the sweep. A random token in place of the job id would leave the stored job-and-attempt keys beside a second key form.
- A delete that keeps failing retries from the same cursor on every sweep, with no limit.
- Deleting an Item deletes no file, and the file sweep deletes the files that no row names. Each sweep lists one page of 100 keys under `items/` from its saved cursor. A sweep runs at most every 30 seconds, from the Worker's cron every minute and the container's tick every 60 seconds. Before each delete it checks whether a Restore holds the library, and it skips the delete when one does. A Restore that takes the library between that check and the delete is the open window of a stalled sweep that [Cancel and resume](export-backup-and-restore.md#cancel-and-resume) records. So the files of a deleted Item can stay for about one minute per 100 keys under `items/`, about 45 minutes for the 4,500 files above. The core tests show it on the Node file store, and a local Worker run (`wrangler dev --local`, 2026-12-13) showed the cron sweep deleting such a file from local R2.
