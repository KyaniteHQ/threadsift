# Export, backup and restore

## The zip

- The app writes its own zip, because D1 cannot export a database that has FTS5 tables, and D1 Time Travel does not cover the files in R2.
- The zip holds no saved secret, owner key, passkey or agent token. The Export and Restore routes refuse agent tokens.
- The Item notes in it come from other people's text, so they keep only readable link targets and escape raw HTML. One click on an `obsidian://` link can overwrite a note.
- A note app reads a bare address up to the next space, backslashes included. So `plainMarkdownWithAddresses` takes the backslashes out of an `http` or `https` address in a title, a Key point, a Highlight or a Note: a character that could start other syntax, such as a bracket, is percent-encoded, and a mark right after the address is an entity, which ends the link. What it cannot place keeps its backslash, such as `&copy;`. Raw HTML inside a post text keeps all of them, because live Markdown around it could pair with a bare `_` or `*`.
- An Item note shows the comments, the community and the pasted text of a Reddit post by the same rules as the Reader (`commentReadable`, `communityOf`, `postMarkdown`).

## The backup list

- A new table in `BACKUP_TABLES`, or a rebuilt one, needs the triggers that `tools/checks/library-change-triggers.ts` writes.
- A new CHECK on an exported table needs the same rule in that table's `BACKUP_TABLES` entry. A row that fails only the CHECK leaves a Restore paused with part of the library written. `test/restore-row-rules.test.ts` compares the two and fails until a new CHECK has a row there that it refuses.
- Never write an exported table with `INSERT OR REPLACE`, because its delete triggers do not fire and a running Export misses the change.

- An Export judges each record by the rule of Restore (`lineVerdict`) and stays `ready` when one fails, because the zip still holds every Note as a file. Settings then names the Items. A record that a later change pass repairs still counts, because Restore reads every line. It does not check the rows for each Item (`perItemMax`).
- A stored text or image that is gone, or larger than `ITEM_FILE_BYTES`, does not stop an Export. Restore leaves only that file out, so the run counts it in `stored` of the tally and Settings names the Item. A file that is too large stays in the zip. A file counts as gone only when the store answers twice that it does not have it. A store that fails, a key it refuses, an image with another size than its row says, and a store that has none of the files asked for (at least 2) still fail the run. A post text that was cut short on the disk is not noticed, because no row holds its size.
- `settledContent` refuses a post text over that limit before it stores the file, so only an older text can be larger.

## Changes while an Export runs

An Export holds back no write. Triggers log every change to `library_changes`, and change passes write the changed rows again. So the zip can hold an old note of an Item beside the newest one, and the note of a deleted Item. `newest-notes.txt` in the zip says which is which for a person who reads it by hand. Restore does not read it.

`filePasses` in `threadsift.json` lists the distinct pass numbers that wrote a file in the `items` folder of a change pass, including notes, in increasing order. Base files have no pass in the list. A pass can write records alone. Before writing rows, Restore checks that the folders and the list agree in both directions. This catches an extra folder, but cannot authenticate a zip whose manifest was changed too.

Keep `fitting` a `findIndex` scan. On Node 26 the optimising compiler got a `while` loop there wrong, and the Export ended `ready` with files missing.

## The Daily copy

- A Daily copy is a run in `exports` with a `copy_url`. The three `copy_` columns are null for an Export the owner starts, and a unique index allows one live run of each kind, so neither replaces or blocks the other.
- `copy_layout` is the hash of the newest migration, `EXPORT_FORMAT` and the columns of `BACKUP_TABLES`. A copy of another layout does not count as today's copy, so an update that changes any of them brings a new one at once. The start of a Restore empties the field, because the older copies hold another library: Settings no longer shows one of them as the last good copy, and a new one starts as soon as the library holds something. While the library is empty Settings shows the last one again, without a problem and without calling it late, because no new copy is due.
- `copy_url` is saved before the first byte is sent, so every object that can be in the bucket has a row. An upload that a second try repeats asks for the object's size first and sends nothing when it is there.
- A copy is `good` only when no record was refused, no stored file is gone or too large, this install could restore the zip, and the bucket reports the size of the zip.
- An empty library, with no Item and no Waiting link, is never copied. The last checkpoint of a copy writes the numbers of Items and Waiting links into its tally (`held`), because the rows counted before miss what changed while the zip was built. A finished copy that holds nothing ends as `replaced` and is not sent.
- `isReplaced` says which copy can go: 7 newer good copies hold something, it is more than 7 days old, and it is not the fullest copy, the one with the most Items of the last 30 days when it has at least twice as many as the newest. So an emptied library and a row of refused Restores push no real copy out, and a library of a few Items after an accident pushes the fullest one out only after 30 days. The price is that an emptied library keeps its copies until newer ones exist, also those with a post that X deleted. Each sweep marks such copies, and the DELETE of a marked copy asks `isReplaced` again.
- A tally without `held` is from an earlier build, and its numbers can be wrong, because the rows were counted before the changes. Such a copy never counts as a replacement and never as the fullest. Each one stays for 30 days and until 7 newer copies with `held` exist, also when the earlier build had marked it.
- Once an hour the sweep asks the bucket for the newest good copy that holds something. Only a 404 counts as gone: the copy is marked removed, so a new one starts unless the library is empty, and the library page says so. Any other answer changes nothing.
- Only the hourly round deletes objects. A bucket can store an upload after it answered the DELETE, and the process that sent it can be gone by then. So a run that never became good stays owed for 24 hours after it ended, and each round deletes its object again.
- The body of the upload is not signed, so the endpoint must be `https`, or `http` on loopback.
- A zip of more than 5 MiB (`COPY_PART_BYTES`) goes up with the multipart calls of S3, because one job ends within 10 minutes and most services take at most 5 GB in one PUT. A job sends parts for about 2 minutes, saves their ETags in the tally (`upload`) and opens the next job, so a cut-off process loses only the parts of its own job. A failed part counts a try only when its job stored none. All parts but the last have the same size, which R2 requires, and 10,000 of them hold the largest zip that a Restore takes.
- The app opens an upload, aborts it and opens another before it sends a part. A key without the right to abort can fill an upload on MinIO and never remove it, so such a key gets no parts. That first abort must be answered with a 2xx, because a 404 can come from a service that does not know the call. The id is saved before the first part, so no part lies under an id that the app does not know, and the app needs no right to list uploads.
- A copy falls back to one PUT when the bucket fails twice in a row before it took a part or when it joins the parts, and in place of giving up after later failures. Any failure counts, not a status: a server that refuses a part unread closes the connection, and S3 answers a slow sender with 400.
- Joining the parts can answer 200 with an error in the body, and its answer can get lost. So only the size that the bucket reports afterwards makes the copy good.
- A part can land after its upload was aborted. So each ended copy with an `upload` in its tally, a good one too, is aborted in every hourly round for 24 hours and until one abort worked. This step has its own limit and never deletes an object.
- A copy that stored no part for a day ends as `gave-up`. Its `updated_at` counts, not `finished_at`, because a slow upload can take longer than a day.
- The endpoint and the bucket name identify the bucket, and the endpoint has no path, so the address of one bucket never begins with that of another. After a change of endpoint or bucket the app starts afresh there and never touches the old one, also not an unfinished upload: it no longer has the key. Setting the old bucket again aborts it.

## Restore

- A Restore takes only a zip of the same migration and the same record layout (`other-release`, `other-build`), and checks this again before each unit. So a new migration makes every earlier Export unusable by the new build. [Restore it with the build that made it](../guides/self-hosting.md#keep-a-daily-copy-in-a-bucket). An update cannot convert a database from before the baseline. Take a fresh Export after a separate conversion. On Cloudflare, take an Export only after the new Worker serves traffic.
- One Restore job does many units, for up to 5 seconds. Each unit saves its rows and its cursor in one transaction, which also reads the run and the migration for the next unit. So a job that dies loses at most the unit it was on, and a second attempt does one unit only.
- A migration that changes or deletes library rows starts with an insert into `guards` that refuses while a Restore is unfinished, or while the newest one failed after it wrote rows. Otherwise the rest of an old zip, or its cancel, would meet converted rows. The Instance then does not start until its previous build has finished or cancelled that Restore.
- Restore refuses an id below 1. No build gives an Item such an id, and an Export would leave out its files and Note.
- A library is empty for Restore when it holds no Item and no Waiting link (`mustBeEmpty`). What an emptied library leaves, such as unused Topics and Tags, the import cursor and the bookmark window (`clearedAtStart`), goes in the guarded batch that starts the Restore. A zip that the check then refuses does not bring it back.
- Restored records keep the ids of the zip. So an owner's write by id sends the `threadsift-database` value and is checked inside its own batch (412 `library-changed`), or a stale tab changes another Item. A new write by id needs the same guard. Agent tokens are exempt by the owner's decision.

## While it runs

- While a Restore holds the library, every write that adds a record to a restored table commits through `heldBatch`, also one that adds no Item, such as the import cursor, the bookmark window or a Provider save.
- Cancel deletes by table. That is safe only because the hold keeps the owner's writes out. A Restore that wrote nothing deletes nothing.
- A Restore checks the CRC-32 and the local header name of notes, images and post texts, not their content.

## Work after Restore

- Work that an Export caught unfinished waits for Try again, so the end of a Restore starts no read of a site or of X. It does start the Digests that wait for a Provider when the Instance has one (`requeuingDigests`), and these use that Provider. Waiting links come back with no next try, so only Try again opens them. A Restore brings no X spend counter, so the day's count starts again.
- A page that the Extension captured and no job has read yet travels in `pending_page`. An Export fails rather than leave one out, because the page cannot be fetched again.
- File keys hold job ids, and `jobs` is not exported. So a Restore raises the `jobs` counter past every restored key, or a later fetch overwrites a restored file.

## Limits

Limits differ by install target. Cloudflare takes 100,000 zip entries, because the directory must fit in memory, and `limits.subrequests` bounds a download. So a large library can export a zip that Cloudflare cannot serve or restore. `cf dev` enforces neither the subrequest limit nor the 128 MB of memory.
