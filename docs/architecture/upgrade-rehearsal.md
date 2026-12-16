# Upgrade rehearsal

`node tools/upgrade-rehearsal.ts --work <new folder outside the repository> [--items <n>] [--target container|d1|all]` rehearses the [two-step update](../../roadmap.md#update-a-copy-from-before-the-baseline) on disposable databases. Run it before a release that adds a migration, and after any change to a historical migration. It exits 1 when a check fails, and its `report.json` holds every line it printed.

## Scope

The rehearsal covers one chain: the release `85dc4a1d`, its 22 later files up to the baseline, the ledger switch and the candidate's files 0001 to 0004. Its lists of rewritten cells, dropped columns, the removed table and the renamed tables (`upgrade-rehearsal-compare.ts`) describe that chain only. A future migration that changes data or drops a column makes the run fail until someone reads the change and edits the list. A green run says nothing about an arbitrary future migration.

## What it runs

It unpacks the release (`85dc4a1d` by default), the last commit before the baseline and the candidate with `git archive`, and installs each copy's production dependencies with `pnpm install --offline --frozen-lockfile` from the local pnpm store, with a `HOME` and an empty npm configuration inside the work folder. Each copy's `packageManager` pnpm comes from the machine's own Corepack cache (`COREPACK_ENABLE_NETWORK=0`), and Git runs with `GIT_NO_LAZY_FETCH=1`. A missing pnpm or package stops the run with exit 2; the tool does not reach the registry. `--work` must name a folder the run creates, in a parent folder that exists: it refuses an existing folder, a path whose real location is inside the repository, and one that has a `private` or `.data` segment. It builds a synthetic library on the release schema and runs the steps of [Moving a database onto the baseline](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline) in order, then the candidate's own migrations.

A check that fails stops the run at once, an unexpected error is recorded as a failed line, and nothing after either is reported as proved. Each comparison names what it covers: every table cell, identity value, `sqlite_sequence` counter, ledger row (id, name, `applied_at`) and the schema. Only the cells a step rewrites are skipped, a column that disappears must be on the list of the 13 this chain drops, and each skip is listed in `upgrade-rehearsal-compare.ts`.

- **Container.** Each stage opens the database with the `openDatabase` of its own archived build (the pre-baseline files with the pre-baseline adapter, the candidate's with the candidate's), one file at a time, in a child process. The runtimes of the release, the 29-file build and the candidate boot on copies, and the Item list is read through every page.
- **Cloudflare.** `wrangler d1 migrations apply`, `execute` and `list` run with `--local --persist-to` against a generated config with a made-up database id and a scrubbed environment (no `CLOUDFLARE_*` variable, `HOME` inside the work folder). The tool refuses a call that lacks `--local`, names `--remote` or `--env`, or persists outside the work folder. The rehearsal does not isolate the network beyond that; nothing in it dials a remote service.
- **Refusals.** The preflight is shown to refuse on five damaged copies: comment ids that collide after normalization, an unfinished Restore, a failed Restore that still holds the library, a ledger name outside the files and a schema that drifted. Each copy's digest is the same afterwards. The preflight also checks integrity, foreign keys, an unfinished Export, a live job claim and free space, but the rehearsal builds no damaged copy for those. On a database still on the 29 files, the candidate's runtime and its `wrangler d1 migrations apply` both fail with "already exists" and leave the copy as it was.
- **Recovery.** A `VACUUM INTO` copy (container) or a copy of the local state folder (D1) is checked against its source, and the container copy is put back under the release runtime, where the old owner password signs in and the Item list equals the original. No application Export is involved.
- **Interruptions.** A child process opens a transaction, runs half of a migration's statements, or all of them with the ledger row, and kills itself with `SIGKILL`. After each kill the copy is opened read-write once, so that SQLite can settle any journal left beside it, and must then equal the state before the file; a rerun must equal an uninterrupted run apart from the time of the last ledger row. The ledger switch is killed after its `UPDATE`, with the `DELETE` not yet run. For D1, `wrangler d1 migrations apply` is killed (process group) after 3 and 12 files; the ledger must then hold more than the release's 7 names and fewer than 29, be a prefix of the files, and the schema must be that prefix's.

## What the rehearsal showed

- Migration 0013 strips `t1_` from comment ids and creates a unique index on `(item_id, generation, id)`. A thread that holds both `t1_x` and `x` fails there. The container then exits at start, and D1 stops with the earlier files applied. The preflight finds such a pair before any write. The tool does not choose which comment to drop; the owner decides.
- Migration 0026 drops `owner.password_hash` and leaves `key_digest` empty. After step 1 the session answers `signed-out` with `needsOwnerKey`, so the owner resets the key from the operator code. Agent tokens keep working and list the same Items.
- A Restore accepts only an archive of the running migration. Every archive made on the release is therefore unreadable after step 1; the owner exports again after the upgrade. The tool does not export or restore archives, so this stays unproved by a run.
- The candidate started before the ledger switch exits at the first baseline statement and leaves the file as it was, on the container and on D1. The release runtime exits on an upgraded database. Both match the doc.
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
