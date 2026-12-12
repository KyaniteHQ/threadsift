# Export, backup and restore

The same zip backs up both install targets and moves a library between them.

## The zip

The manifest is a separate entry from the records, because a CRC-32 needs a whole entry, and one file of every record cannot be written in slices.

**Why the app writes its own backup.** D1's export does not support databases with virtual tables, and the FTS5 tables are virtual (D1 docs, Import and export data). D1 Time Travel restores a database to any minute of the last 30 days on the paid plan (7 on the free plan) and covers the database only, not R2 (D1 docs, Time Travel).

### The backup list

- `database_identity` gets a new value when a Restore finishes, so the web app drops the browser entries it kept for the ids of the earlier library. The Restore also sets its `no_older_on` to NULL, so the Today page tries to pick an older Item again on the day of the Restore.
- A model's or the Grok Bot's AI task keeps its inputs as sent. A task sent before the thread tables lost the `t1_` prefix of their comment ids still holds `t1_` ids.
- The last slice of a Restore ends every restored AI task that still runs as `failed` with the refusal `stale`, because the zip holds neither the callback credential nor the job that would take its answer, and a running Grok Bot task with a later deadline counts against `GROK_BOT_IN_FLIGHT` until that deadline.
- A Restore brings no X API token and no spend counter, so a Restore on the same UTC day starts the X API day limit again.
- A restored `items.digest_failure` can name a cause the destination does not have, such as `key-refused` or `provider-unset`, because the zip holds no Provider key. This is accepted.
- The Export reads the tables in slices, so a `proposals` row and its subject row can land in the zip apart. Restore drops a subject row with no parent, and its finishing slice deletes each `proposals` row left with no subject (`proposalsWithoutSubject`).

## Export

The Export and Restore routes refuse an agent token, because a leaked token must not copy the library in one request.

A slice ends the export `failed` with `list-changed` when the table list differs from the one the export started with. A deploy that changes a table or an exported column of `BACKUP_TABLES` mid-export causes this, and resuming would skip or repeat a table with no error.

### Layout in the file store

- The attempt number is in each object name, so a runner that lost its claim writes other names than the runner that committed the slice. It cannot overwrite committed bytes, its guarded commit fails, and it deletes what it wrote.
- The slices are separate objects, because R2 multipart needs equal parts of at least 5 MiB and the container has no multipart.

### Records

Local figures set `EXPORT_SLICE_BYTES` and `EXPORT_ENTRY_BYTES` (Measured runs). A record file closes inside one slice, so its CRC-32 is known before the next slice starts.

### Item notes, images and post text

`fitting` counts the entries of an Item that fit in a slice with a `findIndex` scan. Keep that form. On Node 26.13.1 a `while` loop returned a wrong count after many Items, and the Export ended `ready` with a zip that lacked a post text file ([measurement](decisions-and-evidence.md#export-entry-count-on-node-26131)). A recursive form needs one stack frame per stored file. Before you change `fitting`, `entriesOf` or `completeLines`, run `pnpm test 4` and `node --test --test-isolation=none test/export-lifecycle.test.ts test/export-slices.test.ts`.

`EXPORT_SLICE_ITEMS` is 40, because each Item read costs 11 D1 statements. A slice of 40 Items runs near 440 statements, and up to 880 when every Item is read again after a miss, against the 1,000 queries of one invocation (arithmetic).

### Note format

The front matter has no `title` key, and `JSON.stringify` writes every front matter string, so a hostile title or author cannot add a key.

`noteMarkdown` writes saved post text and comments as Markdown that other people's text controls, so it keeps nothing a viewer would act on:

- A link keeps its destination only when `isReadableUrl` accepts it, the same filter as the Reader: `http:`, `https:`, `mailto:`, `#` and stored files. A `#` destination stays because it points inside the same note and acts on nothing outside it. Any other link is written as its label in plain text. An image that is not stored is written as a link when `isReadableUrl` accepts its destination (`http:`, `https:`, `mailto:`, `#`), and only an image outside those schemes becomes its alt text, with block markers escaped. One click on an `obsidian://new` link overwrites or appends to another note of the vault with no prompt ([Obsidian URI](https://help.obsidian.md/Extending+Obsidian/Obsidian+URI)).
- A link reference definition whose destination `isReadableUrl` refuses is written as escaped text, because the post text and each comment are written apart and then joined, so a definition in one part would otherwise resolve a reference in another. A definition with an accepted destination stays, and a reference in another part may use it.
- Raw HTML is written as escaped text, block markers included, so escaping a block cannot turn its later lines into a list or a quote.
- A tab in the indentation of a line outside code content is written as spaces, in every saved text, also one with no link or HTML. A tab inside the content of a fenced or indented code block stays, whichever line break the text uses (`\n`, `\r\n` or `\r`). A comment body sits under one `> ` per depth, and a tab stop moves with that prefix, so a body that is indented code alone becomes a raw HTML block under it (two of three depths in a CommonMark renderer, all three in Obsidian 1.15.1 Live Preview). Spaces give a CommonMark renderer the same structure under any prefix.

### Items that change during the export

- The single re-read after a missing file is the only protection against a file deleted during an export. No deletion hold exists.
- An Item deleted or refreshed between two slices of its own entries can leave entries of the old and the new version in the zip. This is accepted.
- If the Today page replaces an older Item that was deleted or became Link-only while an Export runs, two Items in the zip can hold the same `resurfaced_on`. A Restore keeps both dates. Of the Items with that date and fetched content, the Today page shows the one with the highest id. This is accepted; a unique index would make the Restore drop a whole Item.
- The Export reads the live database over minutes, so the zip is not a snapshot. The same statement that reads a page of `items` reads each row's open job kinds (`fetch`, `digest`, `x_verify`), so an Item and its open work come from one read. A row with open work carries `open_work`, its kinds sorted and joined by commas, and a row with a caller-supplied Digest that has not published carries `pending_digest`. Both fields stay out of the other rows, so the zip names each Item with open work and no list of them can reach a cap. The manifest's `openItems` counts those rows, and `recordsOpenWork: true` marks a zip whose rows name every Item with open work. The check refuses a zip (`format`) when `recordsOpenWork` has no `openItems`, when `openItems` is not the number of rows with `open_work`, or, without `recordsOpenWork`, when any row holds `open_work`. A row with `open_work` or `pending_digest` that is not a known kind list or a readable Digest fails the check the same way. A Restore keeps `pending_digest` on the Item, so Try again on a restored Item publishes that Digest without a Provider, whether the Digest retry or a Paste of the link without a Digest reopens it, and both drop one that no longer reads, a Paste with a supplied page included. A Paste with a Digest replaces it. A running Export from an earlier release fails with `list-changed`, because the list of fields of `items` changed.
- Restoring a zip with `open_work` or `pending_digest` needs this release. An older release refuses a zip with a row that holds either field, `pending_digest` alone included, as `unknown-column` and restores nothing. It restores a zip without such a row, and so does this release. A zip made before `recordsOpenWork` existed counts Items with open work in `openItems` and names none, and an Export that read an Item's page and its jobs in two statements can report 0 for an Item that held a job. This release therefore never reads a missing `recordsOpenWork` as no open work: the Restore screen says the zip does not name them (local run, 2026-12-12: a zip of this release refused by the earlier release as `unknown-column`, and an earlier zip restored by this release). The writer and the reader ship in one release, so an Instance on the earlier release cannot restore a zip that names open work. A ready Export reports its tally's `openItems` as it is, with `recordsOpenWork` true when the `list` of its tally equals `STREAM_LIST`. A ready zip kept from the earlier release reports `recordsOpenWork` false, and the screen says the zip does not name those Items, with no word about Try again or a restore. A zip that holds `pending_digest` and no `open_work` row has `openItems` 0 and no notice.

### One at a time, kept 24 hours

- An Export and a Restore never overlap, because an export of a half-restored library would still read as a full backup.
- A `failed` export waits 12 minutes before the sweep removes it: the slice deadline plus the claim margin. The claim of a slice that still runs has then expired, so its guarded commit fails.
- A runner is never cancelled. A slice that a host suspend, `podman pause` or a stalled disk holds for more than 12 minutes can still write objects after its export is `expired`.
- Nothing removes the objects of an export that has no row, such as after a restore of an older database copy.

### Limit of the download on the Worker

The download reads 2 objects per slice plus the tail, and each read is a subrequest of the one invocation that streams the zip. Workers Paid allows 10,000 subrequests (Workers docs, Limits), so a download fits at most 4,998 slices. A library of 4,000 Items with 20 images of 2 MiB each needs 20,000 slices or more and does not fit (arithmetic). The Free plan is not supported. The container has no such limit.

## Restore

### Upload

A retry of a stalled part can land after Start. So `storePart` keeps a part while the Restore still holds its parts, and deletes it otherwise.

### Start and check

- Start deletes the AI tasks that no Digest names (`deletedUndigestedTasks`). A Restore insert that repeats a key is dropped, so a task left on the Instance would take a zip task's id, and the restored Digest would name the wrong row.
- The directory read refuses a zip in which an entry's data reaches the local header of the next entry or the central directory, because each stored entry becomes a file of its own. Only the local header holds the length of its extra field, so the read of an entry adds that length and applies the same limit. In a local run, 500 media rows named 500 entries of 1 MiB that shared one block of a zip of 1.3 MB, and the Restore stored 500 MiB of files.
- The check refuses a zip whose central directory lists more than `RESTORE_DIRECTORY_LIMITS.entries` entries. The limit, 2,000,000, is our choice and no measurement supports it: every unit reads the whole directory again, and the byte limit alone would let a directory hold more entries than a library needs. The check looks up each record file the manifest lists in a set of the entry names. A scan of all entries for each listed name stalled the Node event loop for 55.8 s in one step with 10,000 listed files and 200,000 entries (local run, 2026-12-10).
- The check is its own phase and reads one region of about 8.25 MiB per job (`RESTORE_CHECK_BYTES`), so the Worker never reads a whole zip in one request.

### Schema version

Restore accepts only a zip made at the same database migration, also when that migration changes no record column. There is no upgrade path across migrations. `verifiedRelease` checks the migration again before every unit, so a deploy mid-run ends the Restore `failed` with `other-release`, not `done` with rows silently dropped. The rows written before stay, and the library stays held, until the owner cancels.

### Values

- The check and the write both read a duplicate JSON member the way `JSON.parse` does (the last one wins), because the write binds the re-serialized row.
- D1 lets a bound string hold 2,000,000 bytes, so `RESTORE_BIND_BYTES` is 1,900,000.
- The check refuses a Highlight row with an `exact` that shows no character, because `anchorIn` never ended on it, and one with a `prefix` or `suffix` above `CONTEXT_CODE_POINTS` code points, because the anchor job rescans both once for each place the `exact` occurs.
- The check refuses a manifest counter, and an integer primary key cell, above `RESTORE_ID_LIMIT` (2^48). The last slice raises each `AUTOINCREMENT` counter to the largest value of the zip, so a counter of 2^53-1 made the next insert take 2^53, which is no safe integer: on the Node target the next save answered 500 (local run, 2026-12-10), and nothing lowers `sqlite_sequence` again. The limit still leaves room for about 8.7 x 10^15 later rows. The last slice writes a manifest counter at most `RESTORE_SEQUENCE_WRITE_LIMIT` (2^47), because a counter written at the limit gives the next row an id above it, and the Export of that library then fails its own Restore with `format` (local run, 2026-12-10). A counter of a real library is far below 2^47, so the cap changes none, and the restored rows still raise each counter to their largest id. A row id above 2^47 leaves the same edge, and only an edited zip holds one.
- A row that repeats a key is dropped and counted, not refused. Refusing it would need a staging table that holds every key of a library of millions of rows.
- A Cancel keeps `catalog_version` and `log_start`, so the seeded catalog counter stays and the Log keeps its start date.

### Slices

- A unit takes at most 400 groups (`MAX_TABLE_RUNS`, our cap). Their inserts and tallies use at most 800 of D1's 1,000 queries per invocation and leave 200 for reads, guards and job bookkeeping.
- The last slice raises each `AUTOINCREMENT` counter in `sqlite_sequence` with ordinary `UPDATE` and `INSERT` statements, as the SQLite documentation allows. This ran on the container, on local D1 (`wrangler dev --local`) and on real D1 (Measured runs).

### Files

- An image above `IMAGE_MAX_BYTES` or a post text file above `ITEM_REQUEST_BYTES` counts as missing and is not read, so no unit buffers an entry larger than the app itself writes.
- A unit reads a whole window of entries with one read. A read per file would stream half a part for each file.

### Job ids in keys

A Restore marks the run done in the same batch that queues work, before the Digest check reads the library hold. Otherwise the Restore blocks its own jobs. With a saved Provider it queues the Digests a Provider save would queue and one overview per Topic whose overview omits a digested member or still lists a member that left. SQLite compares the member and Digest pairs with `EXCEPT` so it reads the stored list once for the comparison. The result counts only the Digest jobs. Without a Provider neither job opens. Saving a Provider later queues the missing Digests. Open work at Export is not replayed: a Restore starts no fetch, X verification or Provider call, because a replay reaches the open web, can spend X API credit and can bill the Provider. The insert of an `items` row instead reads its `open_work`. For a `fetch` or `x_verify` it sets `reason` to `gave-up` when the row holds none, so the Item shows as failed and Try again, the owner's own Paste of a known link, reads it again. The Item keeps the text, fetch result and Digest it was exported with: a refresh leaves them in place, and the submission that `x_verify` held is not in the zip because `x_verifications` is not a backup table. For a `digest` it sets `digest_failure` to `gave-up` when the row holds none, so the Item shows its failed Digest with Try again, an older Digest stays readable, and `requeuedDigests` queues nothing for it, because it queues only Items with no `digest_failure` besides `key-refused`. A caller-supplied Digest comes back in `pending_digest`, and Try again on the Digest keeps a readable one and drops an unreadable one, as it does outside a Restore. No migration adds a reason of its own, because a migration makes every earlier zip fail with `other-release`, so these Items read "Couldn’t read the link" or a failed Digest, and the Restore screen says why. A zip with no `recordsOpenWork` marks nothing, and the screen reports the count of open Items it does not name, or that it does not say. Never infer unfinished work from missing text alone: an Item whose fetch concluded with no text is a deliberate Link-only Item.

A file key holds the id of the job that stored it, and the `jobs` table is not exported, so a new Instance numbers its jobs from 1. The finishing slice raises the `jobs` counter to at least the highest job id in the restored keys. Without that, a later fetch could write a key a restored Item names and then delete the restored object as superseded. A key with a job id above `RESTORE_ID_LIMIT` is no Item file key for a Restore (`restorableFileOf`), so the check refuses a row that names one, as a post text key, a media key or an X profile picture route, and the post text replacement and the files unit skip a zip entry that holds one. Otherwise the `jobs` counter would pass the limit the way a manifest counter does. Outside a Restore, `itemFileOf` accepts every safe job id, because the counter can stand at the limit after a Restore and the keys of the next job must still count as Item files for the sweep, the Note export and the Vault path check. A key at the limit leaves the same edge as a row id above 2^47: the next job names an id above it, and the Export of that library fails its own Restore. Only an edited zip holds such a key, the check cannot tell it from a real one, and a Restore never renumbers keys.

### Search

`RESTORE_INDEX_ITEMS` keeps the commit guard below D1's limit of 100 bound parameters per statement.

### Highlights

In a Node run, `projectText` held about 500 MB of heap per MiB of text and aborted under a 128 MB heap at 600 KiB. So a text above `RESTORE_ANCHOR_BYTES` (256 KiB) keeps the exported status of its Highlights.

### While it runs

- The hold refuses a write that adds a record to a restored table, because the new record would take an id or a key that the zip holds.
- Every such write commits through `heldBatch`, because a check before the write can be outrun. A write that is easy to miss is the Import cursor: a batch whose links were all refused adds no Item, so a Restore can start while it runs, and an unguarded cursor write would land in the restored library.
- Two writes are held although the zip does not bring their record back. A Provider save queues Digest jobs. A save of the Reddit setting would be replaced, because the Restore always writes that setting.
- A sweep that read the hold as released can still reach its later stages. So `claimingWeek` and `owedDigests` hold the predicate in their own statement.
- The claim guards the start of a job, not its result. A job claimed before the hold can write its result during the hold. Only the undo of a Cancel meets it, and only a commit after the last undo unit escapes. This is accepted.

### Cancel and resume

- The undo settles a Restore that wrote nothing without deleting (`wroteNothing`), so a queued undo cannot empty a library that holds Items saved since.
- The undo deletes by table, not by Restore. That is safe only because the hold keeps owner writes out of those tables.
- The undo reads one table per query, because D1 refuses a compound `SELECT` of more than a few terms.
- A `files` unit of a cancelled Restore can still put an object after the Cancel. So the `files` phase of a newer Restore waits `RESTORE_SETTLE_MS` (12 minutes) after the last update of every older Restore that reached `files`, then deletes everything under `items/` before its first put.
- That wait does not cover three races, which can still delete or replace the new Restore's object: a put that is still running when the wait ends, a clock step back between the old unit's start and the Cancel, and an undo unit or file sweep that stalls between its listing and its delete.
- The 24 hours that a `gave-up` Restore keeps its parts count against the newest `sweep` claim, not a process clock (`KEPT_FOR_RESUME`). `claimingRun` takes over a claim more than 30 seconds ahead, so a clock step back of more than 30 seconds, or two tick hosts that far apart, can let a Resume pass while a sweep deletes the parts.

## Measured runs

Runs of 2026-11-16 on the container and on a deployed Worker. They do not cover two later Restore changes: the Item-insert guard inside the write batches, and the hold of a failed run. [Open items and unverified claims](open-items-and-unverified-claims.md) lists what no run covers.

| Run | Largest case | Result |
|---|---|---|
| Export on the Worker | 218 entries, 6.1 MB, 4 slices | slice CPU 287 to 556 ms, wall 7.4 to 18.5 s; download 215 ms CPU, 2.1 s wall |
| Restore on the Worker | 116 Items, two preview deployments | 117.8 and 122.6 s in 42 and 41 units; at most 745 ms CPU and 8.8 s wall per unit |
| Restore on the container | 6 Items | 1.2 s |

- All four zip readers (`unzip -t`, `bsdtar -tf`, `7zz t`, and `python3 -I` with `zipfile.ZipFile(...).testzip()`) passed every zip. Every Worker invocation ended `ok`, and the largest slice CPU time, 556 ms, is 0.2% of the 300,000 ms `limits.cpu_ms` in the Wrangler config. Every Restore brought back each row of the zip, dropped 0 rows and left no file missing.
- On the Worker, the Item documents of all 51 Items and the 6 image files equal the live demo's. On the container, the Reader text and images of the checked Items equal the source, and Highlights and a Note added to the copy came back `attached` with `keptHighlights` at 0.
- The container Export ran on a second container from the same image over a copy of the owner's database (`sqlite3 .backup`) and files, because the export route takes the owner's session and no agent can read the owner key.
- An Export started 3 s after an Import of 100 links listed 116 of the 151 Items and counted 65 with an open job. No foreign key column of the zip names a row it lacks. Its Restore brought back 116 Items, 51 Reddit threads and 1,805 comments, and the restored Items had no job to finish them (67 had no Digest).
- A unit takes 2.8 to 3.3 s on the Worker against 1.2 s for the whole 6-Item Restore on the container. How the wall time splits between D1, R2 and CPU is not measured.
- After the third Restore, D1's `sqlite_sequence` held `items` 178 (the manifest value; the highest Item id of the zip is 143), and the next `POST /api/items` got id 179. Had the writes been skipped, SQLite would have handed out 144.

`wrangler dev --local` does not enforce the 128 MB isolate limit (Workers docs, Limits), so the slice size comes from local figures of 2026-11-15 on the owner's workstation:

- A slice of 23 MiB raised Node's peak resident memory from 296 to 450 MiB over 6 slices, so a slice is 8 MiB.
- A slice of about 8.4 MiB took 226 to 321 ms of wall time on local workerd over 200 Items with 300 KB of post text each (15 slices).
- CRC-32 of 24 MiB took 101 to 104 ms in Node (5 runs).
