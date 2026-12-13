# Export, backup and restore

The same zip backs up both install targets and moves a library between them.

## The zip

The manifest is a separate entry from the records, because a CRC-32 needs a whole entry, and one file of every record cannot be written in slices.

**Why the app writes its own backup.** D1's export does not support databases with virtual tables, and the FTS5 tables are virtual (D1 docs, Import and export data). D1 Time Travel restores a database to any minute of the last 30 days on the paid plan (7 on the free plan) and covers the database only, not R2 (D1 docs, Time Travel).

### The backup list

- `database_identity` gets a new value in the batch that inserts the first restored records, and again in the finishing batch. An update of a row the Instance already holds does not count: the upsert of a one-row table that the Instance seeds, such as `log_start`, leaves the value alone, because the batch checks that the row is absent before its upsert. The Reddit setting is written only by the finishing batch, so it adds no change of its own. The batch records the change under `library-renamed` in the run's tallies, so a later batch does not name the library again. A Cancel keeps the current value, so a Cancel before any record is inserted leaves the value unchanged. The web app drops the browser entries it kept for the ids of the earlier library. Each new value sets `no_older_on` to NULL, so the Today page tries to pick an older Item again on the day of the Restore.
- Restored records keep the ids of the zip, so an id that a tab read before the Restore can name another record after it. An owner-session write that names a record by id (a Note save, a Highlight save or removal, an Item delete, a Digest retry, an overview retry, and Accept or Reject of a Proposal) sends the `database` of `GET /api/session` that the tab read in the `threadsift-database` header. The check is in the write's own batch, because a check before the write can be outrun. A value that is not current, or no value, answers 412 with `code` `library-changed`, also while a Restore holds the library. An overview retry that the batch refuses, one that finds no Topic, a Digest retry that does not queue, and a Reject that finds nothing to reject read the value beside the facts that decide the answer, so a tab that read the earlier library gets 412 and never a 409, a 404 or a record of the restored library. A Note save reads the current value in the same batch as the newer Note it compares with, so a tab that read the earlier library gets 412 and never a Note conflict. The web app does not retry a 412. The Reader keeps the unsaved Note in its field and offers neither conflict choice. A refused Accept or Reject shows the row's failure alert and Retry, and reads no Proposal, because the same id can name another Proposal in the restored library. An agent token is exempt, by owner policy. A tab that loaded after the first restored records and before the finishing batch holds the value of those records, so its deletes work until the finishing batch. The tab that started, cancelled or resumed the Restore takes each new value straight from the Restore status, with no session read that could fail, so it can follow the run, Cancel and Resume. It does so only while that Settings screen is open: a control answer or a Restore status that arrives after the owner left Settings is dropped, because a screen that the change does not mount again still shows the earlier library's records. Such a tab takes the new value at its next session check, on the next visit to Settings, after a 401 or at a page load, and until then its writes by id answer 412. An upload that meets an upload already open reads that upload's status through the same section, so once the owner left Settings it neither reads it nor resumes it. An upload already sending its parts still sends them and its Start. The Settings screen of the tab that follows a Restore stays open across each change it takes from the Restore status and keeps showing while the new library's shared Look loads, while the Library and every screen mounted afresh wait for that Look, and its pending Look choices move to the new value, a choice that browser storage refused included, and are sent in the order the owner chose them. After the Instance accepts a Start, Resume or Cancel, the tab reads the Restore status on the polling interval until a read shows that run under the value the tab holds, a newer run or no run, so a failed status read cannot leave it on the earlier library. A tab that only opened Settings checks its session instead. The browser keeps, with the value it entered last, the time that answer arrived. It stores that time in the field `askedAt`, which earlier versions filled with the request's start, so tabs of both versions read each other's record. A value for a different library replaces it only when its request started after that time, because only that request certainly read the database later. The tabs make that comparison, the write of the new value, the tab's own switch to it and the removal of the earlier library's entries as one step under a Web Lock, so two tabs cannot interleave them. Every Restore status goes through the same comparison before the Restore section shows it, also one that names the tab's own library. Only the tab that follows the run may switch to the library a status names. A tab that only opened Settings checks its session for that. The tab drops any value the comparison refuses, without changing its screen or browser storage, and reads again. So a late answer cannot name an earlier library again or delete the newer library's browser entries, with three limits. A device clock that steps back can upset the order. HTML does not promise that one browser process sees another's storage write at once, so a small gap between processes remains. A browser without Web Locks runs the same step without the lock, so two of its tabs can interleave it. Any other change of library, such as a session check after a 401 that finds a restored library, mounts the signed-in screens again, and each screen that shows records sends the value it loaded its records under.
- Three kinds of owner write by id send no `threadsift-database` header. A Reading progress write checks the `database` in its body in its own batch and answers 409. Agent token writes and the Restore controls name records that an Export does not hold, so a Restore cannot replace them.
- A model's or the Grok Bot's AI task keeps its inputs as sent. A task sent before the thread tables lost the `t1_` prefix of their comment ids still holds `t1_` ids.
- The last slice of a Restore ends every restored AI task that still runs as `failed` with the refusal `stale`, because the zip holds neither the callback credential nor the job that would take its answer, and a running Grok Bot task with a later deadline counts against `GROK_BOT_IN_FLIGHT` until that deadline.
- A Restore brings no X API token and no spend counter, so a Restore on the same UTC day starts the X API day limit again.
- A restored `items.digest_failure` can name a cause the destination does not have, such as `key-refused` or `provider-unset`, because the zip holds no Provider key. An interrupted Digest replaces only a missing failure or `key-refused` with `gave-up` so a Provider change cannot restart it.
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
- An Export takes several reads of the live database. Each page of `items` and its open jobs come from one SQL statement, so a refresh that finishes between pages cannot separate an Item from the work it had when read.

### Unfinished work in an Export

Keeping `open_work` on the Item avoids a growing list of ids in the manifest. Reading both together also keeps the count consistent if a job finishes during the Export.

An unpublished caller-supplied Digest travels in `pending_digest`. It can remain on an Item after Restore and before Try again, even with no open job. Export omits an unreadable pending Digest so the rest of the library stays recoverable. Restore refuses a zip that supplies an unreadable value.

A page that the Extension sent and no fetch has published yet travels in `pending_page`, with the address it was captured at in `pending_page_address`. Both are read from the Item's fetch job, and both are written back onto a fetch job, so a retry fetches the page with the address that gives it its metadata and relative image links, also for an Item saved through a short link or under an older spelling of its key. A page also marks its Item as an interrupted fetch (`gave-up`), so no Digest job starts on the Item's older text.

Export fails the whole export with `record-refused` when a page is not one Restore reads (the Paste's schema and `PAGE_BYTES` of the stored text, and an address a page can be sent for) or whose address does not normalize to the Item's key (a key that is an older spelling of that identity counts), or whose address, the Item's key or its `original_url` is over `PAGE_LINK_BYTES` (500,000 bytes), or when the serialized record plus its newline would pass `RESTORE_LINE_BYTES`; it never leaves a page out, because a zip without it would look complete. A record without a page keeps the earlier behaviour. The slice budget counts the page and its address as written in the line, with quotes and backslashes escaped. The log line `export-record-refused` names the Item and the reason; the Export screen points to it, and saving the page again does not clear a stored link over the cap. Restore refuses a zip that holds only one of the two fields or whose page or address fails those checks, applying the same identity rule to the record's `normalized_url`.

A Paste with a page, also one that sends `content` too, is checked against `PAGE_LINK_BYTES` in three steps. The first runs on the URL the route has trimmed and validated, before the link is normalized and before the Paste's own lookups: it refuses a URL above the cap, measured in bytes before the link is parsed, and then a normalized key above it. The route may already have read the database to check the caller, so this step does not come before every database read. The second runs after the Paste's lookup, on the address the Instance stores for the link (the link without its user name and password, which the Item row keeps as `original_url`) and on the key it stores, and refuses when either is above the cap. The third is in the write itself: it refuses, after the delete, thread and daily budget checks and before it closes or opens any job, when the Item already holds an `original_url` above the cap, so a plain Paste that stored a long address meanwhile cannot get a pending page.

The cap keeps the links of the Item row and of the fetch job row under D1's 2,000,000 bytes; it does not promise that every other Item row fits. The failure above therefore needs an Item saved before the cap.

A Restore writes the page of the first record of each id and key, and only when no earlier record of the zip made that Item and the Item that survived has that id and key, onto a closed fetch job of the Item, which makes it dormant: it runs nothing. A dormant page is a `fetch` job in state `done` that still holds `page`, because every other closed job clears it. A second Export reads it again from there.

The next Paste of the link without a page (Try again) opens its fetch job with the dormant page and address of that moment, read by the statement that opens it, and clears the dormant one in the same batch, so a Paste that was slow to start cannot run a page that a later Paste replaced or published. A fetch that cannot read the page in time retries, and when it gives up it keeps the page and any supplied Digest for the next Try again, and closes the Item's Digest jobs so that none runs on the older text. The publish of the page opens Digest work again.

A Paste with a different page, or a supplied thread, drops a supplied Digest that waited for the earlier capture, in the batch that closes it; the same page again and a Try again keep it. A Paste with a page, and any job that closes the Item's intake jobs (a publish, an X withdrawal), clears the dormant page. A fetch that gives up also keeps its page this way. No other job data leaves the Instance.

Upgrade the receiving Instance first. An older reader refuses any of the new fields with `unknown-column` before writing records. A running Export from the earlier release fails with `list-changed` because the Item fields changed. A ready Export keeps its count. The tally stores `recordsOpenWork` with the count so a later change to the field list cannot change what a ready zip reports. The Export screen warns about compatibility even if the only new fields are `pending_digest` or `pending_page`; the tally holds one flag for each.

Local compatibility check on 2026-12-12 with `node archive.mjs "$reader" restore "$zip"` in a scratch directory, using the test Instance. The reader at `9807eebb` refused a zip with unfinished work as `unknown-column` and left the library empty. The current reader restored all 11 Items from the earlier writer and reported eight unfinished Items without naming them.

An older zip can count unfinished Items without naming them. Some earlier writers read the jobs separately, so even a zero count cannot establish that every job had finished. Restore reports that uncertainty and leaves the Items alone. Missing text alone can mean an intentional Link-only Item.

### One at a time, kept 24 hours

- An Export and a Restore never overlap, because an export of a half-restored library would still read as a full backup.
- A `failed` export waits 12 minutes before the sweep removes it: the slice deadline plus the claim margin. The claim of a slice that still runs has then expired, so its guarded commit fails.
- A runner is never cancelled. A slice that a host suspend, `podman pause` or a stalled disk holds for more than 12 minutes can still write objects after its export is `expired`.
- Nothing removes the objects of an export that has no row, such as after a restore of an older database copy.

### Limit of the download on the Worker

The download reads 2 objects per slice plus the tail. Each read is a subrequest of the one invocation that streams the zip, and so is each D1 query of that request, because Cloudflare counts every call to R2 or D1 as one ([Workers limits, Subrequests](https://developers.cloudflare.com/workers/platform/limits/#subrequests)). A download of S slices whose request makes Q D1 queries needs 2S + 1 + Q subrequests. It fits only while that sum stays within L, the subrequest limit per invocation, so it fits at most ⌊(L − 1 − Q) / 2⌋ slices. `limits.subrequests` in the Wrangler configuration sets L. Without it, L is 10,000 on Workers Paid, and the setting can raise it to 10,000,000 ([Wrangler configuration, Limits](https://developers.cloudflare.com/workers/wrangler/configuration/#limits)). Our configuration does not set it until a run on a deployed Worker checks a raised limit. At 10,000, a library of 4,000 Items with 20 images of 2 MiB each needs 20,000 slices or more and does not fit (arithmetic). The Free plan is not supported. The container has no such limit.

## Restore

### Upload

A retry of a stalled part can land after Start. So `storePart` keeps a part while the Restore still holds its parts, and deletes it otherwise.

### Start and check

- Start deletes the AI tasks that no Digest names (`deletedUndigestedTasks`). A Restore insert that repeats a key is dropped, so a task left on the Instance would take a zip task's id, and the restored Digest would name the wrong row.
- The directory read refuses a zip in which an entry's data reaches the local header of the next entry or the central directory, because each stored entry becomes a file of its own. Only the local header holds the length of its extra field, so the read of an entry adds that length and applies the same limit. In a local run, 500 media rows named 500 entries of 1 MiB that shared one block of a zip of 1.3 MB, and the Restore stored 500 MiB of files.
- The check refuses a zip whose central directory lists more than `RESTORE_DIRECTORY_LIMITS.entries` entries. The limit, 2,000,000, is our choice and no measurement supports it: every unit reads the whole directory again, and the byte limit alone would let a directory hold more entries than a library needs. The check looks up each record file the manifest lists in a set of the entry names. A scan of all entries for each listed name stalled the Node event loop for 55.8 s in one step with 10,000 listed files and 200,000 entries (local run, 2026-12-10).
- The check and the tables phase take the record files from one layout (`recordLayout`): each listed file of a table whose manifest count is above 0, and each `again/` record file that an entry of `replaced.records` names, in table order and then by folder. The check counts the lines of exactly these files. In both formats it refuses a nonempty entry under `records/` that the layout leaves out, such as a name that ends in a slash, because the check would count its lines and the tables phase would never insert them. An empty folder entry is neither read nor counted.
- The record layout and the tables phase's lookup of its next file expand no entry of `replaced.records` into a list of files. The layout parses each name against `replaced.records`, and the kept-task pass and the page reads, at most 32 each per unit, scan the entries for one name at a time. With 600,000 `again/` record files, a list and a map of those files held 50.9 MiB in each check unit and 34.1 MiB in each tables unit (local run, 2026-12-13). `checkedEntries`, `postTextRows` and `fileWindow` still index the whole directory, and [Open items and unverified claims](open-items-and-unverified-claims.md#restore) lists them.
- The check is its own phase and reads one region of about 8.25 MiB per job (`RESTORE_CHECK_BYTES`), so the Worker never reads a whole zip in one request.

### Schema version

Restore accepts only a zip made at the same database migration, also when that migration changes no record column. There is no upgrade path across migrations. `verifiedRelease` checks the migration again before every unit of the tables, files, search, highlights and finish phases, so a deploy mid-run ends the Restore `failed` with `other-release`, not `done` with rows silently dropped. The rows written before stay, and the library stays held, until the owner cancels. The units of the undo that a Cancel starts do not check the migration, because they only delete.

### Values

- The check and the write both read a duplicate JSON member the way `JSON.parse` does (the last one wins), because the write binds the re-serialized row.
- D1 lets a bound string hold 2,000,000 bytes, so `RESTORE_BIND_BYTES` is 1,900,000.
- The check refuses a Highlight row with an `exact` that shows no character, because `anchorIn` never ended on it, and one with a `prefix` or `suffix` above `CONTEXT_CODE_POINTS` code points, because the anchor job rescans both once for each place the `exact` occurs.
- The check refuses a manifest counter, and an integer primary key cell, above `RESTORE_ID_LIMIT` (2^48). The last slice raises each `AUTOINCREMENT` counter to the largest value of the zip, so a counter of 2^53-1 made the next insert take 2^53, which is no safe integer: on the Node target the next save answered 500 (local run, 2026-12-10), and nothing lowers `sqlite_sequence` again. The limit still leaves room for about 8.7 x 10^15 later rows. The last slice writes a manifest counter at most `RESTORE_SEQUENCE_WRITE_LIMIT` (2^47), because a counter written at the limit gives the next row an id above it, and the Export of that library then fails its own Restore with `format` (local run, 2026-12-10). A counter of a real library is far below 2^47, so the cap changes none, and the restored rows still raise each counter to their largest id. A row id above 2^47 leaves the same edge, and only an edited zip holds one.
- A row that repeats a key is dropped and counted, not refused. Refusing it would need a staging table that holds every key of a library of millions of rows.
- A Cancel keeps `catalog_version` and `log_start`, so the seeded catalog counter stays and the Log keeps its start date.
- The tables phase checks that every Reddit setting record has the key 1, as the table's one-row constraint requires, but does not write it. The finishing batch writes it from the zip, or deletes the setting when the zip holds none. A Cancel always comes before that batch, so it keeps the Instance's own setting. The batch sets the setting's restored and dropped counts instead of adding to them, because the tables phase of an earlier version counted the record already.

### Slices

- A unit takes at most 400 groups (`MAX_TABLE_RUNS`, our cap). Their inserts and tallies use at most 800 of D1's 1,000 queries per invocation and leave 200 for reads, guards and job bookkeeping.
- The last slice raises each `AUTOINCREMENT` counter in `sqlite_sequence` with ordinary `UPDATE` and `INSERT` statements, as the SQLite documentation allows. This ran on the container, on local D1 (`wrangler dev --local`) and on real D1 (Measured runs).

### Files

- An image above `IMAGE_MAX_BYTES` or a post text file above `ITEM_REQUEST_BYTES` counts as missing and is not read, so no unit buffers an entry larger than the app itself writes.
- A unit reads a whole window of entries with one read. A read per file would stream half a part for each file.
- A post text file the zip lacks counts as missing, and the batch that counts it clears the Item's `post_text_key` and `article_words`. Otherwise the restored Item names a file the Instance never stored and keeps the word count of a text it cannot show.
- That batch binds the owner and name of every missing file in the window as one JSON value, and D1 refuses a string above 2,000,000 bytes ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). A post text name may hold any number of digits, so the window stops before the missing file that would take the value past `RESTORE_BIND_BYTES`, and the next unit starts at that file. A window always takes its first missing file. The check of a format 2 zip refuses an Item file key that the file store could not write (`parseFileKey`), in a record and in a post text file that the replacement could take, so such a key holds at most 247 bytes, its pair 267 and the files cursor 281. Format 1 keeps its older key check, which lets a key run to the length of a record line, so a format 1 zip with a key near D1's limit can still fail its files unit on D1.

### Replaced Items

Restore reads format 1 and format 2. A format 2 zip also holds, under `again/`, the records and files of the Items that changed while the Export ran, with an index of those Items and a list of the AI tasks they replace or keep. A release that reads only format 1 refuses a format 2 zip at the manifest check with `format`.

- The check refuses a manifest that names more `again/` files than the zip holds entries, before it builds any list of names, because the manifest gives each record file only as a count.
- The check also refuses a task page whose count passes `REPLACED_TASK_IDS`, a kept count above the page's count, and task pages that hold more than two tasks for each replaced Item (its superseded and its winning task), before it plans the kept-task passes. The passes size their bits from these counts, and the check reads a task page only when a lookup reaches it.
- The ordinary records of a replaced Item are skipped, and only its rows in the `again/` folder that the index names are inserted, so each Item is inserted once and the restored and dropped counts hold only the rows that were inserted or refused. This holds for an upload that does not change after Start. [Open items and unverified claims](open-items-and-unverified-claims.md#restore) lists a part that changes.
- The tables cursor moves past skipped lines as well as inserted ones, so a resumed unit starts after the last line the previous unit read. A unit whose lines were all skipped writes no row and no count, so the database identity does not change before the first restored row.
- The check counts instead of pairing each line with its index entry. Every stream it compares (the winning `items`, the ordinary `digests`, and the `digests` and `ai_tasks` of each `again/` folder) must hold strictly increasing ids, so a stream whose matched lines equal the lines the index owes holds exactly one line for each replaced Item.
- A unit reads at most `REPLACED_PAGES_PER_UNIT` (32) index and task pages, and a window ends before the line whose lookup would need one more. The limit is our choice; no measurement supports it.
- The AI tasks a replaced Item keeps stay in the ordinary records. The check finds each one exactly once, in passes of at most `KEPT_PASS_IDS` (16,384) tasks with one bit each, so the check cursor holds at most 2,048 bytes of bits. A pass after the first reads the ordinary `ai_tasks` files again, so an Export that replaced many Items with unchanged Digests reads them once more for every 16,384 kept tasks. Such a pass reads at most `RESTORE_RESCAN_ENTRIES` (32) files per unit, because each file costs reads of the file store and an empty file costs no bytes. The 32 is a conservative bound; no measurement supports it.
- An AI task of a replaced Item, winning or kept, must name that Item or no Item. A task the Instance creates for a Digest names the Digest's own Item (`startTask` and `startBotTask`), and nothing changes `ai_tasks.item_id` later. A format 1 Restore checks only that a task's Item exists, so a library it brought back can hold a Digest whose task names another Item, and an Export carries that pair as it is. The check refuses another Item with `format`, because the insert would drop such a task as an orphan, and its Digest with it.
- Every ordinary copy of a winning AI task must equal the winning line, which the check compares by SHA-256. It holds at most `RESTORE_TASK_COLLISIONS` (256) such hashes, our choice, and refuses a zip with more.
- A post text file is looked up only among the files of the folder its row came from, so a replaced Item never takes the older text that the ordinary files still hold.
- The unfinished work a format 2 Restore reports counts the logical `items` rows it sends to the insert, including any the insert then drops as a repeated key, so the open work of a replaced Item's older row is not counted.

### Work after Restore

A Restore marks the run done in the same batch that queues work, before the Digest check reads the library hold. Otherwise the Restore blocks its own jobs. With a saved Provider it queues the Digests a Provider save would queue and one overview per Topic whose overview omits a digested member or still lists a member that left. SQLite compares the member and Digest pairs with `EXCEPT` so it reads the stored list once. The result counts only Digest jobs. Without a Provider neither job opens.

Recorded work waits for Try again. Replaying it could contact a site, spend X API credit or bill a Provider. The Item keeps its saved text, fetch result and any published Digest.

- A fetch or X verification interruption leaves the Item with a fetch failure. Try again repeats the Paste, with the captured page when the interrupted fetch held one. The zip excludes `x_verifications`, so a retry cannot recover the verification submission itself.
- An interrupted Digest gets a failure that prevents automatic retry, even when the previous failure was `key-refused`. An ordinary key refusal without an interrupted job remains eligible when the owner saves a Provider.
- Try again reuses a readable supplied Digest. Repeating the request while its fetch is open keeps that Digest. A newly supplied Digest replaces it.
- Try again after an interrupted fetch of an Extension capture fetches the captured page, not the link, because the signed-in text exists only in that page. It runs only when the owner starts it.

The existing `gave-up` failure makes Try again available without a migration. A new migration would make earlier zips fail the release check with `other-release`.

### Job ids in keys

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
- The wait reads the wall clock, so a clock step forward can end it early. `unitFence` narrows the window in which an older unit can still start a file operation. It does not close it. Before each put and each delete of a unit, the first cleanup and the deletes of the undo included:
  - The unit starts no such step after `RESTORE_UNIT_DEADLINE_MS` from its own start.
  - Once 2 seconds have passed since the unit last saw its Restore at the same state, phase and cursor, it reads the Restore again. It stops if a Cancel, a failure or another attempt moved the Restore on. It also stops if the read took 2 seconds or more from when it was sent, and if the elapsed time since the last accepted sight, or the duration of the current read, comes out negative, so neither a late answer nor a negative reading counts as a fresh sight. After the read it checks the unit deadline again. The first sight is the read of the Restore when the attempt starts. A D1 query for every put would pass the 1,000 queries of one invocation, and the 2 seconds cap the reads at about 300 in a unit of 10 minutes.
  - A newer Restore whose older Restore reached `files` waits 2 seconds on a timer before its first cleanup.
- Those guards measure time with `performance.now()`, and what that clock is differs by install target:
  - Container: Node 26.15.0 computes `performance.now()` from `uv_hrtime()` ([node_perf.cc](https://github.com/nodejs/node/blob/v26.15.0/src/node_perf.cc#L375-L378)), which libuv documents as "not related to the time of day and therefore not subject to clock drift" ([uv_hrtime](https://docs.libuv.org/en/v1.x/misc.html#c.uv_hrtime)). A step of the wall clock does not move it, so the 2-second fence, the deadline and the 2-second wait hold there as long as the database answers and the file store calls start in the order the code issues them.
  - Cloudflare: workerd returns from `performance.now()` exactly what `Date.now()` returns, "due to Spectre concerns" ([performance.c++ at 9b3e8aa](https://github.com/cloudflare/workerd/blob/9b3e8aa7cfa5da8f2408c4461634c42ca2f05310/src/workerd/api/performance.c%2B%2B#L29-L34)). That time is the request's wall-clock date, and `IoContext::observeTime` keeps it from going below an earlier reading only under the input lock of a Durable Object ([io-context.c++ at 9b3e8aa](https://github.com/cloudflare/workerd/blob/9b3e8aa7cfa5da8f2408c4461634c42ca2f05310/src/workerd/io/io-context.c%2B%2B)), which a Restore unit does not hold. On a deployed Worker it also advances only after I/O ([Workers, Performance and timers](https://developers.cloudflare.com/workers/runtime-apis/performance/)). So on Cloudflare a step of the wall clock moves the deadline and the fence. A step forward ends them early. A step back stops the unit when it makes the elapsed time since the last accepted sight of the Restore, or the duration of the current read, negative. A smaller step back, one that leaves both at zero or above, postpones the next check and the deadline.
- So on Cloudflare an older unit starting a file operation after a newer Restore's first cleanup is not excluded. The two isolates share no clock, and a read of the Restore that is younger than 2 seconds says nothing about the moment the file call reaches R2. On the container, a file call that an older unit issued before the newer cleanup can still reach the disk after it. For a put, that is the accepted race of a put in flight. A delete of the older Restore's first cleanup or of its undo is a further case: the Node file store first locates each file and then removes its path, and nothing ties the removal to the file it located, so a delete still running can remove the file that the newer Restore wrote at the same key. Writing each Restore's files under keys of its own closes these cases ([Later ideas](../../roadmap.md#later-ideas)).
- Deleting an Item deletes none of its files. The file sweep collects them ([Database and search, Files](database-and-search.md#files)). A delete that listed the Item's folder could otherwise reach the files of a restored Item with the same id.
- When the Daily check withdraws an X post, its guarded batch reads the Item's post text and media keys before it clears them, so it deletes exactly the keys that batch withdrew. After the batch it deletes them at once. It skips a key that a row names again. It reads whether a Restore holds the library in the same batch as the rows that name those keys, and skips the delete when one does. After the last withdrawal of a check, the cleanup of the Exports the withdrawals retired reads the hold before it starts and again before it deletes each page of their objects. Each hold check guards only the delete that follows it: a check that finds a Restore skips that delete, and a later check that finds the library open lets its delete go ahead. The file sweep's Export cleanup removes the objects left behind, and the file sweep collects any other file left in the Item's folder. A Restore can still take the library between the last hold check and the delete of a page. The window between the hold check and the delete of the withdrawn Item's files waits for the owner's decision, and [Open items and unverified claims](open-items-and-unverified-claims.md#restore) lists it.
- Two races stay accepted, and each can still replace or delete the new Restore's object: a put that is still running when the wait ends, and a file sweep that stalls between its check and its delete. A staged run of the production Restore functions over an in-memory file store showed both (2026-12-13). The put in flight replaced "new" with "old", and the stalled sweep delete removed the new file. A delete of an older Restore's cleanup or undo that is still running in the container's file store is a third case of the same kind. No run staged it, and it waits for the owner's decision ([Open items and unverified claims](open-items-and-unverified-claims.md#restore)). Writing each Restore's files under keys of its own would close all three ([Later ideas](../../roadmap.md#later-ideas)).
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
