# CI, releases and rollback

What the workflow files and tools do not show: why they work as they do, and the steps a person runs by hand.

## Gate

- `main` requires the check `gate`. Give no workflow a `paths` filter at its top level, because a skipped workflow leaves its required check pending.
- A docs-only push to `main` takes only the docs checks when the push run of the commit before it had succeeded. Otherwise the full gate runs, so docs cannot overtake an unfinished deploy.
- A pull request always takes the full gate, also when it changes only docs, because a job that sorts the changes first would hold up every other job by about 15 seconds.
- The core, worker, smoke, screens, deploy and image jobs delete the files of the skip list in `tools/docs-skip.sh` first. When one of them fails because such a file is missing, take that path off the list. The `static` and `extension` jobs keep every file, because the source archive of the Extension needs the README.
- A push that reuses its pull request's result also reuses that run's dependency audit, whatever its age.
- An environment that holds a secret admits only `main` (`live`, `post-merge`), or `main` and `v*` tags (`extension-stores`). This is a repository setting.
- No review of a change runs in CI with a ChatGPT sign-in, because the repository is public.

## Jobs without Nix

The jobs of a pull request and of a push to `main` use no Nix, so a broken devenv setup does not fail them. It shows locally, in the live check, in the store workflow or at a release, which do use Nix. The devenv tasks and the gate share `tools/image-build.sh` and `smoke/worker-server.ts`.

- pnpm 12 reads `pnpm_config_store_dir` and ignores `npm_config_store_dir`.
- `setup-pnpm` reuses `node_modules` only on an exact match of the lockfile and the files beside it. A key that falls back to an older entry makes the cache grow with every update, until unpacking it takes longer than a fresh install. The `extension` and `deploy` jobs switch the cache off: the first so that every pull request proves an install from the registry, the second because it holds the Cloudflare token.
- GitHub lets a pull request read only its own caches and those of `main`. A push that reuses a pull request's result runs no check, so the `caches` job fills the caches of `main`.
- Playwright installs without `--with-deps`, because the runner already has every library Chromium needs and the `apt` step takes 10 to 30 seconds. When a new runner image lacks one, Chromium fails to start and names it.
- The smoke job builds the image in memory and as a single layer, from the same `Containerfile`. The image job keeps the layers, because it fills the layer cache.
- Do not cache the devenv closure: measured, it made every job slower.
- An HTTP 429 on a Nix input download is a throttle, not the hourly quota. Rerun the job.
- The image and smoke jobs stay on a pinned runner version, because rootless Podman depends on its kernel setting and `COPY --parents` needs a newer Podman than Ubuntu 24.04 ships.
- A failed write of the layer cache fails the image job. Rerun it once the registry answers.
- A new container package on ghcr.io starts private, and only its settings page can make it public.

## Dependency updates

Renovate is the only update bot. Dependabot's version and security pull requests stay off in the repository settings, or both would open one for the same bump.

- pnpm refuses a version younger than 3 days, also a security fix. Add such a package to `minimumReleaseAgeExclude`, and remove the entry in the next pull request that touches the package.
- Renovate cannot update devenv, so `devenv.lock` moves by hand:
  1. Run `devenv update`.
  2. Set `@playwright/test` to the version of the new `playwright-driver`.
  3. Set `.node-version` to the new Node, and the Corepack version in the `setup-pnpm` action to the new `pkgs.corepack`.
  4. Run `devenv tasks run ci:gate`, `devenv tasks run smoke:worker` and `devenv tasks run smoke:container`.

## Contributor licence agreement

Only collaborators can open a pull request (a repository setting), and no check asks for a signature. Before you merge a pull request from anyone but the owner or Renovate, look for the signing comment that `CLA.md` asks for. Before you open pull requests to everyone, add an automatic check again.

## Live demo

- The check that `main` has not moved is a step of the deploy job, and the group `live-deploy` uses `queue: max`. As a job of its own, or without the queue, an older commit could deploy last.
- A deploy error does not prove that the new version is not live, because `cf` can publish the version before it fails.
- A failed migration rolls back alone. The earlier files of the same run stay applied.
- Keep manual deploys, from the dashboard or the CLI, out of a running deploy job. They bypass its queue, and `cf` cannot make a rollback depend on the current deployment.
- Keep `previewUrls` at `false`. Otherwise every old version stays reachable at its own address with the live bindings, and Cloudflare Access does not guard it.
- `THREADSIFT_PUBLIC_ORIGIN` is set outside the configuration. `cf deploy` has no `--keep-vars`, so `keep_bindings` in `cloudflare.config.ts` asks Cloudflare to keep such variables. A deploy without it deletes the variable, and the Worker then answers on its `workers.dev` address too.
- In CI, `cf deploy` stops when the Worker was last changed in the dashboard, unless it gets `--force`. Both deploys and the README's button command pass it, because `keep_bindings` already keeps what an owner sets there.
- Every resource is named after its Worker. Keep the names in `cloudflare.config.ts`: without one, `cf` takes a failed read of the Worker's settings for a new Worker and binds an empty database.
- A deploy fails when a secret that the configuration declares is missing on the Worker. So only the live demo declares its two. An Instance without them still deploys, and its setup page tells the owner to add them.
- `cf deploy` creates a database it does not find. The live deploy stops before that, so a lost database is not replaced by an empty one.
- Never replace `THREADSIFT_SECRET_KEY` over existing data: the saved secrets could not be opened again.
- Restore a lost resource by hand before the next deploy: a Worker with its original `THREADSIFT_SECRET_KEY`, a database from a backup, a Queue `threadsift-live-jobs` with its consumer.

### A migration that copies a table

- It needs free room of about the table with its indexes, on the container's volume or under D1's limit (10 GB on Workers Paid, 500 MB on Free). `cf d1 get <database id>` prints the size now.
- D1 gives a query 30 seconds. A copy of 500,000 comments took about 6 s on local D1.
- D1 keeps foreign keys on. To rebuild a table that others reference, set `PRAGMA defer_foreign_keys = on`, set a copy aside, drop the table, create it under the same name with its unique index, and fill it, as migration 0023 does. A `__new_` table renamed over the dropped one fails at the commit.
- Renaming the old table in place keeps its old CHECK names, so the schema would differ from a fresh one.

### Dry run of a migration

`node tools/migration-dry-run.ts <database file>` applies the pending migrations to a copy. `--rollback <sql file>` also checks that this file gives the copy back.

- `--seed` tests the newest file of the migration folder. For an older one, pass `--migrations` with a folder that ends at that file.
- Equal results say nothing about the files that Items store.
- A container's database file is a valid source. D1 cannot export a database with FTS5 tables, so there run `cf d1 raw <database id> --local --persist-to <folder> --sql="$(cat <sql file>)"` on a local database with the same migrations. D1 applies a file whole or not at all.

## Live check

- The Worker run saves no Provider, so it proves neither the HTTP and Workers AI executors on the Worker nor the scheduled handler. The container run proves the Claude Code executor. Neither presses Try again.
- The container run installs Claude Code with the 3-day wait, so a release that breaks the executor fails the check only days later.
- When the owner's plan is at its usage limit, Verify fails with `provider-busy`. That is not a fault of the build.

## Which build an Instance runs

An Instance reports no build, and its image label `org.opencontainers.image.version` holds only the release version. Every step below only reads.

### A container Instance that follows `ghcr.io/kyanitehq/threadsift:main`

1. Read the image digest on the host, as the user that runs the container:

   ```sh
   podman image inspect "$(podman inspect <container> --format '{{.Image}}')" --format '{{json .RepoDigests}}'
   ```

   Take the `sha256:` value of the entry that starts with `ghcr.io/kyanitehq/threadsift@`. An image with no such entry did not come from the registry, and step 2 cannot name its build.
2. Map the digest to commits. Put the whole `sha256:` value in the placeholder. The `gh` login needs the `read:packages` scope:

   ```sh
   gh api --paginate '/orgs/KyaniteHQ/packages/container/threadsift/versions?per_page=100' --jq '.[] | select(.name == "<sha256:digest>") | .metadata.container.tags'
   ```

3. Read the tags. Each `sha-<commit>` tag names a commit that pushed this image. Ignore `main` and the bare 64-character tags, which are layer cache. One digest can carry several `sha-` tags, because a commit that changes nothing the build reads gives the same image. A docs-only commit, or one that `main` had already passed, can have no tag.
4. To learn whether the image holds a change, run `git merge-base --is-ancestor <commit of the change> <oldest commit among the tags>`. Exit code 0 means yes. A change that touches nothing the build reads is in no image.
5. Cross-check with the newest migration that the Instance applied:

   ```sh
   podman exec <container> node -e 'const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(process.env.DATA_DIR + "/threadsift.db", { readOnly: true }); console.log(db.prepare("SELECT name FROM d1_migrations ORDER BY name DESC LIMIT 1").get().name)'
   ```

   Compare it with the newest migration of the commit:

   ```sh
   git ls-tree --name-only <commit>:migrations | grep '\.sql$' | tail -n 1
   ```

   The names match when the container runs that commit. An older name means an older build. A newer name means a newer build, or a rollback after a newer one migrated the database. A match only bounds the build, so the digest decides.

### The live demo Worker

The build is the commit of the newest gate run on `main` whose deploy step succeeded. Read it from the runs, because a local command against `--mode live` is forbidden ([Live deployment guard](../testing.md#live-deployment-guard)):

```sh
found=
for id in $(gh run list --repo KyaniteHQ/threadsift --workflow gate.yml --branch main --event push --limit 20 --json databaseId --jq '.[].databaseId'); do
  sha=$(gh run view "$id" --repo KyaniteHQ/threadsift --json headSha,jobs --jq '.headSha as $sha | .jobs[] | select(.name == "deploy") | .steps[] | select(.name == "Migrate the live database and deploy the live Worker" and .conclusion == "success") | $sha')
  [ -n "$sha" ] && { echo "$sha"; found=1; break; }
done
[ -n "$found" ] || echo "no successful deploy step in the newest 20 runs"
```

Read the step, not the `deploy` job: the job also succeeds when `main` had moved on and it skipped the step. Step 4 above then tells whether the build holds a change. The answer can be wrong in three cases:

- A queued or running deploy does not count yet.
- A failed step can still be live ([Live demo](#live-demo)).
- A deploy or rollback from the dashboard or the CLI leaves no run.

## Releases

1. Write release notes by hand under `## Unreleased` in the root changelog as each change lands: two or three plain sentences, then "Before you update" (migrations, the rollback floor, manual steps, the Extension and bot versions this Instance expects), then Added, Changed, Fixed and Security. Changes to the bot's files also go into the bot changelog.
2. `node tools/release.ts v<version>` opens the release pull request. `--dry-run` shows it first and writes nothing. A stable release cuts the `## Unreleased` section. A release candidate leaves it there.
3. After the merge, the owner tags the squash commit and pushes the tag, which starts the release workflow. The tag ruleset `release tags` lets only an admin create, move or delete a `v*` tag.

- A tag is `v<X.Y.Z>` or `v<X.Y.Z>-rc.<N>`. Any other `v*` tag that starts with a digit fails the `plan` job and publishes nothing.
- A patch release never carries a migration, so an image tag such as `1.4` is always safe to follow.
- When a stable tag fails, delete it, fix the cause on `main` and tag again. Until it is deleted, it keeps the moving image tags from every older tag, and the plan reads the changelog at the tagged commit.
- Rerun only the failed jobs, never all jobs: a new build pushes new digests, and the version tag never moves to them.
- A rerun of a stable release's `publish` repeats the saved plan. Once a newer release has moved the `release` branch, the job stops before it moves an image tag. When the `publish` of a newer stable tag has not finished, finish that one first, because the job moves the image tags before the branch.
- A published GitHub Release takes no new file, because the repository uses immutable releases. So the job fills a draft first.

### Extension stores

The `stores` job promises that a stable release is submitted to both stores, not when they show it. Chrome reviews for days or weeks. Firefox usually publishes within 24 hours.

- **Only the owner can do:** the Chrome registration, visibility and signing key change; the first upload of a listing in each store; the Google Cloud service account; the Firefox account and API credentials; every answer to a reviewer.
- Before `v1.0.0` the Extension can go to the stores alone:
  1. Raise the version in `package.json`, `extension/package.json` and the label of the `Containerfile` in a pull request, and merge it.
  2. After the owner's yes, run the release workflow by hand on `main` with `dry_run` off and that version as `extension_version`. It makes no tag, image or GitHub Release.
  3. Run it again with `dry_run` on to read what both stores show.

  Anyone who can start a workflow can do this, without the admin right that a `v*` tag needs, so the tool refuses version 1.0.0 and above, a release candidate, and every version once a stable tag exists. The daily status run starts with the first stable tag, so until then only step 3 shows a rejection.
- The first listing in both stores is `0.9.0`, uploaded by hand, so the slow first review ends before `v1.0.0`. If Chrome still reviews it then, the workflow cancels that review and submits `1.0.0`.
- Chrome's API shows neither the version nor the time of a draft, so the job stops when an upload is less than 24 hours old. After such a stop, or a failed upload, discard the draft on the Package tab and rerun the job 24 hours after the failed run.
- Chrome allows 6 cancels a day, and a cancel loses the review.
- `wxt submit` cannot upload a CRX, so it serves Firefox only.
- `FIREFOX_EXTENSION_ID` holds the numeric id, because `wxt submit` strips the braces that Firefox needs to find a guid.
- Chrome sign-in uses a short-lived token of the service account. The key secrets are only a fallback. The submission of 0.9.1 on 2026-12-27 used the token.
- The environment `extension-stores` has no reviewer, so a release needs no click. A manual run works only on `main`, because a run on a tag would execute that tag's code with the store secrets.
- The daily status run fails when a store is still behind 21 days after a stable tag. GitHub stops the schedule after 60 days without activity in the repository.

### Verified CRX uploads

Since 2026-12-07 Chrome accepts only a CRX signed with the key in the secret `CHROME_CRX_SIGNING_KEY`. The other copy is in the owner's secret store. Keep it out of the repository and out of the owner's Google account, because whoever holds the account could then publish.

- Never store the signed CRX as an artifact: the repository is public, so anyone could download it before the release.
- When the key is lost, no update can be uploaded until the store's support replaces it, which takes up to a week. Then commit the new public key and set the new secret in one change. The next dry run (the release workflow, started by hand) shows the new SHA-256.

## Moving a database onto the baseline

`migrations/0000_baseline.sql` replaces the 29 migrations `0000_schema.sql` to `0028_x_reader_grok_cli_removed.sql` and builds the same schema. A database that applied the 29 needs only its `d1_migrations` ledger changed. Until then the new build fails with `table "agent_tokens" already exists`: the container exits, and a deploy stops before it publishes the Worker.

Finish these steps before the new image starts or the deploy runs. Work from a checkout, with its packages installed, of the commit that adds the baseline, which `git log --diff-filter=A --format=%H -1 -- migrations/0000_baseline.sql` prints, because a later migration fails steps 2 and 5. The later migrations apply after step 6.

The D1 commands take a database id and reach the real database unless they have `--local`. `npx cf@1.3.0 d1 list --name <database name>` prints the id as `uuid`. The checkout of that commit has no `cf` of its own, so `npx` fetches it. Sign in first with `npx cf@1.3.0 auth login`. Before step 4, check that the id is the database that the Instance's Worker binds in the Cloudflare dashboard, because a command that reaches another database rewrites that ledger.

An older database first updates through the 29 files (step 1), which has three traps:
- 0013 stops at a thread of `reddit_comments` that holds both `t1_x` and `x` (the container exits, D1 keeps the earlier files applied). Find such a pair first. The owner decides which comment goes.
- 0026 drops the password, so the owner resets the owner key with the operator code. Agent tokens keep working.
- An Export made before the update no longer restores. Export again afterwards.

1. **Check the precondition.** The ledger lists exactly the 29 old names. `SELECT count(*), min(name), max(name) FROM d1_migrations` returns `29`, `0000_schema.sql` and `0028_x_reader_grok_cli_removed.sql`, and the names equal the output of `git ls-tree --name-only "$(git log --diff-filter=A --format=%H -1 -- migrations/0000_baseline.sql)^:migrations/" | grep '\.sql$'`. A database that lists fewer names runs an older release. Update it to the last commit before the one that adds `migrations/0000_baseline.sql`, so the 29 files apply, and then start here.
2. **Compare it with the baseline.** Build a scratch database from the baseline: `sqlite3 baseline.sqlite < migrations/0000_baseline.sql`, or for D1 `npx cf@1.3.0 d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --persist-to <folder>`. The `sqlite3` must be 3.42 or newer, because the baseline seeds `log_start` with `unixepoch('subsec')` and an older `sqlite3` fails at that row. Read both databases with this query and compare the output; the outputs must be equal.

   ```sh
   QUERY="SELECT type, name, tbl_name, sql FROM sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' AND substr(name, 1, 4) <> '_cf_' AND name <> 'd1_migrations' ORDER BY 1, 2"
   ```

   For a container, run `diff <(sqlite3 baseline.sqlite "$QUERY") <(sqlite3 <copy of the database file> "$QUERY")`. For D1, run `npx cf@1.3.0 d1 raw <database id> --sql "$QUERY" | jq -S '.[0].results'` once for the real database and once with the id of the scratch database and `--local --persist-to <folder>`, and `diff` the two outputs.
3. **Stop every writer, then back it up.** Stop every writer: for a container, stop it; for a Worker, stop its HTTP requests, its Queue consumer and its cron trigger. Keep them stopped through step 5. For a container, run `sqlite3 <database file> "VACUUM INTO '<backup file>'"`. For D1, run `npx cf@1.3.0 d1 time-travel get-bookmark <database id>` and write down the bookmark. Then read the row counts with `SELECT (SELECT count(*) FROM items) AS items, (SELECT count(*) FROM digests) AS digests, (SELECT count(*) FROM highlights) AS highlights` and write them down.
4. **Replace the ledger rows with the baseline name.** Save these two statements as `baseline-ledger.sql`:

   ```sql
   UPDATE d1_migrations SET name = '0000_baseline.sql' WHERE name = '0028_x_reader_grok_cli_removed.sql';
   DELETE FROM d1_migrations WHERE name <> '0000_baseline.sql';
   ```

   For a container, run `sqlite3 -bail <database file> "BEGIN" ".read baseline-ledger.sql" "COMMIT"`. For D1, run `npx cf@1.3.0 d1 raw <database id> --sql="$(cat baseline-ledger.sql)"`. The `UPDATE` keeps the `applied_at` of the newest row, which the live deploy compares before it rolls back.
5. **Check the result.** The ledger holds one row, `0000_baseline.sql`, and the row counts equal those of step 3. For a container, `node tools/migration-dry-run.ts <copy of the database file>` prints `applied: none`. For D1, `npx cf@1.3.0 d1 migrations list <database id>` prints `[]`.
6. **Start the new build.** Let the writers run again once it has started.

To undo the move, restore the backup of step 3: copy the backup file over the database file [without its old log](#copying-a-containers-database-file), or run `npx cf@1.3.0 d1 time-travel restore <database id> --bookmark <bookmark>`. Every write since then is lost. An older image, or a deploy from an older checkout, fails on a moved database, because it applies `0000_schema.sql` again.

## Rollback

A container can run an older image tag, and an older Worker version can take all traffic again. Neither undoes a migration. "Before you update" in the changelog names the oldest build that works with the newest migrations.

For a Worker, find the `version_id` in the first command's output and pass it to the second:

```sh
pnpm exec cf workers deployments list --worker <your Worker>
pnpm exec cf workers deployments create --worker <your Worker> --strategy percentage --versions '[{"version_id":"<version id>","percentage":100}]' --bypass-deployment-checks
```

- **The older build fails on the new schema.** This happens after a migration that adds a `NOT NULL` column or a key, or that renames or drops a table, column or trigger the older build uses. Go back to the data from before the migration, and lose every later write. On a container, put back the copy of the database file made before the update, [without its old log](#copying-a-containers-database-file). On D1, run `pnpm exec cf d1 time-travel restore <database id> --timestamp <a minute before the migration>`. Time Travel reaches back 30 days on Workers Paid and 7 on Free, and does not cover the files in R2.
- **A migration narrowed a CHECK.** The older build can save a value that the CHECK refuses, so undo the schema. The migration's changes to data stay.
- **Undo a schema with a rollback file.** Check the file first with a [dry run](#dry-run-of-a-migration). Stop every writer. On a container, run `sqlite3 -bail <database file> "BEGIN" ".read <rollback file>" "COMMIT"`. On D1, run `pnpm exec cf d1 raw <database id> --sql="$(cat <rollback file>)"`. The file must also delete the migration's row from `d1_migrations`, or the next update skips the migration.
- **Saved secrets.** A build that seals secrets as `v2` re-seals them at its first start, and an older build cannot open them. Save each secret again in Settings, or restore the database from before that start.
- **The live demo.** The deploy job rolls back by itself only to a deployment made after the newest D1 migration.

### Copying a container's database file

SQLite writes to a write-ahead log, `threadsift.db-wal`, beside `threadsift.db`, with an index of it in `threadsift.db-shm`. A container that stops cleanly empties and removes both. One that was killed leaves them, with the newest writes only in the log.

- To take a copy, stop the container and run `sqlite3 <database file> "VACUUM INTO '<backup file>'"`, which reads the log too. A plain copy must take the log with it.
- To put a copy back, stop the container and delete `threadsift.db-wal` and `threadsift.db-shm` first. An old log beside another database file can damage it.
