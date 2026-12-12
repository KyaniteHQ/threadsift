# Upgrade rehearsal

`node tools/upgrade-rehearsal.ts --work <new folder outside the repository> [--items <n>] [--target container|d1|all]` rehearses the [two-step update](../../roadmap.md#update-a-copy-from-before-the-baseline) on disposable databases. Run it before a release that adds a migration, and after any change to a historical migration. It exits 1 when a check fails, and its `report.json` holds every line it printed.

## What it runs

It unpacks the release (`85dc4a1d` by default), the last commit before the baseline and the candidate with `git archive`, and installs each copy's production dependencies. It builds a synthetic library on the release schema and runs the steps of [Moving a database onto the baseline](ci-releases-and-rollback.md#moving-a-database-onto-the-baseline) in order, then the candidate's own migrations.

- **Container.** The real Node runtime of each build boots on copies of the database, and the migrations run through `openDatabase`, one file at a time.
- **Cloudflare.** `wrangler d1 migrations apply`, `execute` and `list` run with `--local --persist-to` against a generated config with a made-up database id and a scrubbed environment (no `CLOUDFLARE_*` variable, `HOME` inside the work folder). The tool refuses a call that lacks `--local`, names `--remote` or `--env`, or persists outside the work folder.
- **Refusals.** The preflight refuses on a ledger that is not the files, a schema that drifted, a failed integrity or foreign-key check, an unfinished Restore or Export, a live job claim, too little free space, and comment ids that collide after normalization. Each refusal is proved on a damaged copy, and the file's digest is the same afterwards.
- **Recovery.** A `VACUUM INTO` copy (container) or a copy of the local state folder (D1) is checked row by row against its source, and the container copy is put back under the release runtime, where the old owner password signs in and the Item list equals the original. No application Export is involved.
- **Interruptions.** A child process opens a transaction, runs half of a migration's statements, or all of them with the ledger row, and kills itself with `SIGKILL`. After each kill the copy must equal the state before the file, and a rerun must equal an uninterrupted run. The same holds for the two ledger statements. For D1, `wrangler d1 migrations apply` is killed (process group) after 3 and 12 files, and the ledger must be a prefix of the files with the schema of that prefix.

## What the rehearsal showed

- Migration 0013 strips `t1_` from comment ids and creates a unique index on `(item_id, generation, id)`. A thread that holds both `t1_x` and `x` fails there. The container then exits at start, and D1 stops with the earlier files applied. The preflight finds such a pair before any write. The tool does not choose which comment to drop; the owner decides.
- Migration 0026 drops `owner.password_hash` and leaves `key_digest` empty. After step 1 the session answers `signed-out` with `needsOwnerKey`, so the owner resets the key from the operator code. Agent tokens keep working and list the same Items.
- A Restore accepts only an archive of the running migration. Every archive made on the release is therefore unreadable after step 1; the owner exports again after the upgrade. The tool does not export or restore archives, so this stays unproved by a run.
- The candidate started before the ledger switch exits at the first baseline statement and leaves the file as it was. The release runtime exits on an upgraded database. Both match the doc.
- A killed migration leaves a hot rollback journal once its transaction has outgrown the page cache (44 of 44 kills at 6,000 Items). A read-only connection cannot recover it ("attempt to write a readonly database"). The next writer opens and recovers it, as a restarted container does.
- Reading Wrangler's local SQLite file while `migrations apply` runs makes workerd fail with `SQLITE_BUSY_RECOVERY` and the command exit 1. The D1 interruption therefore reads only Wrangler's own output until the kill.
- `wrangler d1 execute --file` prints one result per statement, so a seed of 6,000 Items overflows a default 1 MB `spawnSync` buffer and the exit status reads as missing.

## Measured on 2026-12-12

Command: `node tools/upgrade-rehearsal.ts --work <folder> --items 6000`, Node 26.15.0, Wrangler 4.172.1, local disk. The library held 6,000 Items, 7,200 thread comments, 4,800 Digests and 600 Highlights in a 9.1 MB database.

| Measure | Result |
|---|---|
| Recovery point (`VACUUM INTO`) | 49 ms |
| Step 1, 22 files, writers stopped | 459 ms in all; slowest 0013 (61 ms, copies the comments) and 0008 (56 ms); the other files 12 to 25 ms |
| Database file after step 1 | 9.15 MB to 10.38 MB (dropped copies leave free pages) |
| Ledger switch | 16 ms |
| Step 2, 3 files | 102 ms; 0003 with its `read_to_end` backfill 48 ms |
| D1 step 1 by Wrangler | 12.2 s in all, of which about 2.5 s is Wrangler's start |
| D1 step 2 by Wrangler | 2.5 s |

A file's time here is the write pause of a container or of one D1 batch. At this size every file stays near the cost of opening the database; the table copies in 0008 and 0013 are the only visible work. The figures say nothing about a library of the owner's size: pass a larger `--items` and read the same lines.

## What it leaves out

- Scans, index builds and Vault work are counted by statement kind only. No seeded Instance has a Vault, so the Vault mirror is not exercised.
- The Worker is not started on the local D1 state. D1 is checked at the database level: ledger, schema, rows, owner and token rows.
- Local D1 has no Time Travel, so the D1 recovery point is a copy of the state folder, and a bookmark is not rehearsed.
- Old Export archives are not restored, and the Restore refusal is read from the code and the doc.
- The seed is synthetic and small. Its comment ids alternate between `t1_` and plain forms, which is the only data shape that 0013 rewrites.
