# Upgrade rehearsal

`node tools/upgrade-rehearsal.ts --work <new folder outside the repository> [--items <n>] [--target container|d1|all]` rehearses the two-step update of a copy from before the baseline ([Moving a database onto the baseline](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline)) on disposable databases. Run it before a release that adds a migration, and after any change to a historical migration.

## Scope

The rehearsal covers one chain: the release `85dc4a1d`, its 22 later files up to the baseline, the ledger switch and the candidate's files after the baseline. Its lists describe that chain only. A future migration that changes data or drops a column makes the run fail until someone reads the change and adds its file to `upgrade-rehearsal-lists.ts`. A green run says nothing about an arbitrary future migration.

## What it runs

The rehearsal builds a synthetic library on the release schema and runs the steps of [Moving a database onto the baseline](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline) in order, then the candidate's own migrations. The tool never reaches the package registry. It refuses an existing `--work` folder, a resolved path inside the repository or a path with a `private` or `.data` segment.

The comparison reads only the columns both sides hold, so it cannot see a column that a file adds.

The tool refuses a Wrangler call that lacks `--local`, names `--remote` or `--env`, or persists outside the work folder. The rehearsal does not isolate the network beyond that; nothing in it dials a remote service. After each kill of an interrupted migration, the rehearsal opens the copy read-write once, so that SQLite can settle any journal left beside it.

## What the rehearsal showed

- Migration 0013 strips `t1_` from comment ids and creates a unique index on `(item_id, generation, id)`. A thread that holds both `t1_x` and `x` fails there. The container then exits at start, and D1 stops with the earlier files applied. The preflight finds such a pair before any write. The tool does not choose which comment to drop; the owner decides.
- Migration 0026 drops `owner.password_hash` and leaves `key_digest` empty. After step 1 the session answers `signed-out` with `needsOwnerKey`, so the owner resets the key from the operator code. Agent tokens keep working and list the same Items.
- A Restore accepts only an archive of the running migration. Every archive made on the release is therefore unreadable after step 1; the owner exports again after the upgrade.
- A Key point can start with a NUL character. The Digest schema counts that character, and SQLite's `length()` stops before it ([Database and search](database-and-search.md#migrations)). The seed holds a published Digest and a Digest sent with a Paste that have such a Key point, and 0011 and 0015 keep both.
- At 6,000 Items every one of the 44 step 1 kills left a non-empty `<file>-journal` beside the database. The run counts this and does not require it, and it does not show that SQLite replayed the journal. What the run proves is the state after the kill and the first read-write open.
- Reading Wrangler's local SQLite file while `migrations apply` runs makes workerd fail with `SQLITE_BUSY_RECOVERY` and the command exit 1. The D1 interruption therefore reads only Wrangler's own output until the kill.
- `wrangler d1 execute --file` prints one result per statement, so a seed of 6,000 Items overflows a default 1 MB `spawnSync` buffer and the exit status reads as missing.

## Measured on 2026-12-13

Command: `node tools/upgrade-rehearsal.ts --work <folder> --items 6000`, Node 26.15.0, Wrangler 4.172.1, local disk; the whole run took 5 minutes. The library held 6,000 Items, 7,200 thread comments, 5,200 Digests and 600 Highlights in a 9.3 MB database.

| Measure | Result |
|---|---|
| Recovery point (`VACUUM INTO`) | 181 ms |
| Step 1, 22 files, writers stopped | 1.87 s in all, each file's time including a child process that opens the archived build; slowest 0013 (248 ms, copies the comments) and 0008 (197 ms); the other files 44 to 113 ms |
| Database file after step 1 | 9.4 MB to 10.7 MB (dropped copies leave free pages) |
| Ledger switch | 30 ms |
| Step 2, 3 files | 173 ms; 0003 with its `read_to_end` backfill 77 ms |
| D1 step 1 by Wrangler | 16.3 s in all, of which about 6 s is Wrangler's start |
| D1 step 2 by Wrangler | 6.5 s |

A file's time here is the write pause of a container or of one D1 batch. At this size every file stays near the cost of opening the database; the table copies in 0008 and 0013 are the only visible work. The figures say nothing about a library of the owner's size: pass a larger `--items` and read the same lines.

## What it leaves out

- The rehearsal does not run the fold of the search parts, which the application does after the update. It checks that 0004 leaves every part pending, `search_index` holding every part and `search_words` empty.
- Scans, index builds and Vault work are counted by statement kind only. No seeded Instance has a Vault, so the Vault mirror is not exercised.
- The Worker is not started on the local D1 state. D1 is checked at the database level: ledger, schema, rows, owner and token rows.
- Local D1 has no Time Travel, so the D1 recovery point is a copy of the state folder, and a bookmark is not rehearsed.
- Old Export archives are not restored, and the Restore refusal is read from the code and the doc.
- The preflight's integrity, foreign-key, Export, job-claim and free-space refusals have no damaged copy in the rehearsal.
- The seed is synthetic and small. Its comment ids alternate between `t1_` and plain forms, which is the only data shape that 0013 rewrites.
- The seed gives most step 2 files nothing to change: it writes no Proposal, Export, Vault queue row, X thread, image, saved Provider or Grok Bot task, so no run shows the context that 0011 rewrites for a Related pick the Grok Bot answered before the update. Its one Pin and one linked video are there for the counters of `pins` and `media`: each table has issued id 9 and deleted that row, so a file that rebuilds the table without its counter fails the counter comparison. It holds one job that 0008 deletes, an Export job whose Export is gone, and every seeded AI task is one that 0010 deletes. The conditions of the other tables that lose rows pick every seeded row, so a run does not show that they leave out the rows their files delete. A run proves the columns a file drops and what a file does to the seeded tables. The other step 2 entries come from reading the files.
