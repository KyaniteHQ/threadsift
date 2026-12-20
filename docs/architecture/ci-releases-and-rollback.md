# CI, releases and rollback

The workflows build, publish and check Threadsift, and one keeps a Cloudflare copy current. This page holds the reasons, measurements and outside facts behind them that the workflow files do not show.

## Gate

- On `main`, a docs-only push takes the docs checks only when the push run of the previous tip succeeded. Otherwise the full gate runs, so docs cannot overtake an unfinished code deployment.
- The core workflow runs `extension:package` before it removes the files on the docs-only skip list, because the package command archives the tracked files and the source archive must hold the README the store reviewer reads. If a job that docs mode skips fails because it needs a missing file, remove that path from the list.
- A push that reuses a matching pull request gate trusts that run's dependency audit and container smoke results, whatever the run's age. The next full gate checks current advisories and runs container smoke with the layers available then.
- The test runner's shard deadline is one minute for each file of an even split, and at least 10 minutes ([Testing](../testing.md#commands)). With the 4 shards of a hosted runner it is longer than the `check` job's 20-minute limit, so the job limit ends a hung shard before the runner does.
- The core tests share the `check` job with the build, audit and design check. Container smoke finished last among the jobs that `gate` waits for in each of three hosted runs on 2026-11-21, so a separate core test job would not shorten the gate.
- The `check` job times Worker startup as part of `ci:build`. The [startup measurements](decisions-and-evidence.md#worker-startup) explain the budget and what the check reads.

The hosted runs on 2026-11-21 measured these wall times, in seconds. The core test task is part of `check`.

| Gate run | `check` | Core test task | Container smoke | Worker smoke |
|---|---|---|---|---|
| [44931363097](https://github.com/KyaniteHQ/threadsift/actions/runs/44931363097) | 167 | 87.5 | 171 | 98 |
| [44934357522](https://github.com/KyaniteHQ/threadsift/actions/runs/44934357522) | 139 | 61.4 | 159 | 100 |
| [44934665337](https://github.com/KyaniteHQ/threadsift/actions/runs/44934665337) | 167 | 91.4 | 198 | 109 |

On 2026-11-21, Playwright reported 1.1 minutes in each of two local runs of `devenv tasks run smoke:container`. Both runs used the same 5 s job-loop poll.

## Setup action and caches

- Corepack. The devenv shell uses the unmodified `pkgs.corepack`, because `cache.nixos.org` holds it, so cold runners skip its build and install checks.
- pnpm store. pnpm 12 reads `pnpm_config_store_dir` for the cached store and ignores `npm_config_store_dir`.
- Nix store. The setup action uses binary caches and caches no devenv closure. Restoring a cached closure increased the median setup time in every job in five alternating pairs of manual gate runs on 2026-11-21. Each pair ran the [action without a store cache](https://github.com/KyaniteHQ/threadsift/actions/runs/44926470981) at `039827b4` and the [cached variant](https://github.com/KyaniteHQ/threadsift/actions/runs/44926483697) on a branch that adds only the closure cache to that action. Every restore hit the cache.

| Hosted setup step | Binary caches alone, median (range) | With cached closure, median (range) |
|---|---|---|
| `check` | 53 s (40 to 61 s) | 58 s (54 to 68 s) |
| Container smoke | 52 s (43 to 69 s) | 57 s (53 to 68 s) |
| Worker smoke | 55 s (50 to 60 s) | 61 s (48 to 79 s) |

## Nix input downloads

A cold runner downloads each locked GitHub input as a tarball from `api.github.com`, and these downloads can meet HTTP 429. With `cache-nix: "true"`, the setup action caches `~/.cache/nix`, Nix's tarball and fetcher caches (about 108 MB compressed), so a warm runner makes none.

- A cache is not signed, and any run on the default branch can write the one that a later run restores ([GitHub dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), cache poisoning). The `cache-nix` input of the setup action is therefore off by default, and only a job that holds no secret and no write token sets it to `"true"`: the `core` job of `check`, and the `docs` and `smoke` jobs of the `gate` workflow. Every other job, the `deploy` and `image` jobs of `gate`, the `extension`, `build` and `stores` jobs of `release`, the `status` job of `extension-stores`, and `live-check`, downloads its inputs cold. Those jobs can meet the 429 below, and a rerun is the answer. The pnpm store cache stays on in them, except in the `image` job of `gate`, which sets `cache-pnpm` to `"false"`, and in the arm64 leg of the `build` job of `release`, which turns it on for amd64 only. It stays on elsewhere because `pnpm install --frozen-lockfile` checks every package against the integrity hash of `pnpm-lock.yaml`.
- The action installs `devenv` from the locked `nixpkgs` revision with that input's `narHash` in the flake reference, so Nix refuses a tree that differs from the one `devenv.lock` records, whatever the fetch cache holds ([flake references](https://nix.dev/manual/nix/stable/command-ref/new-cli/nix3-flake.html)). A wrong `narHash` fails with `NAR hash mismatch`.
- The 429 is not the hourly quota. The workflow token's `GET /rate_limit` read a `limit` of 5000 with 54 used (2026-11-08), and [another author](https://www.d12frosted.io/posts/2026-06-29-chasing-a-github-429) got the same 429 with 0 of 5000 used. The cause may be GitHub's anti-abuse limit on the addresses that runners share. This is an inference, because GitHub shows no counter for it.
- A cache made by a pull request run is visible only to that pull request's merge-ref runs, and a run on any branch restores the default branch's caches ([GitHub dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)).
- Only a full core check on `main` seeds the design-check engine cache there. Changing the engine's version therefore requires a full push gate.
- Retries. Nix makes up to 5 attempts at a throttled download, then fails the job. The action adds no retry, because a retry on the same address hides a throttle and does not avoid it. Rerun the job.

## Merging

`main` requires one aggregate `gate` job, a branch protection setting. The workflows use no workflow-level `paths` filter, because a skipped workflow leaves its required checks pending.

## Dependency updates

- Renovate is the one update bot. Dependabot's own version and security pull requests stay off in the repository settings, because both bots would open a pull request for the same bump.
- When Renovate bumps pnpm, `updateArtifacts` of its npm manager rewrites the `+sha512.<hex>` hash in `packageManager` from the registry's integrity for the new version. The container build checks that hash.
- Renovate's security pull requests skip the 3-day wait. A fix younger than 3 days still fails pnpm's install, so that pull request also adds the package to `minimumReleaseAgeExclude` in the pnpm workspace settings. The entry does nothing once its version is 3 days old, so the next pull request that touches the package removes it.
- Renovate's `nix` manager reads only `flake.nix` and `flake.lock`, and Renovate has no devenv manager, so `devenv.lock` moves by hand. The `devenv` CLI that the CI workflows install comes from the `nixpkgs` input that `devenv.lock` pins, so the CLI version moves with the lock too:
  1. Run `devenv update`.
  2. Set `@playwright/test` to the version of the new `playwright-driver`.
  3. Run the gate and both smoke targets (`devenv tasks run ci:gate`, `devenv tasks run smoke:worker`, `devenv tasks run smoke:container`).

## Secrets and forks

- The environments `live` (the live deploy) and `post-merge` (the live check) admit only `main`. This is a repository setting.
- The review of a change runs on the owner's machine and never in CI. OpenAI's CI guide says "Do not use this workflow for public or open-source repositories" about ChatGPT sign-in ([CI/CD auth](https://learn.chatgpt.com/docs/auth/ci-cd-auth)).

## Contributor licence agreement

The repository lets only collaborators open a pull request: `gh api repos/KyaniteHQ/threadsift --jq .pull_request_creation_policy` prints `collaborators_only`.

- The pinned action reads at most 100 commits, so the workflow rejects a pull request with more. Squash it first.
- The folder `version1` identifies the agreement version a signature covers. Give a changed agreement a new folder, and keep the old ledger and agreement in Git history.
- GitHub reports `issue_comment` runs on the head of `main`. Check the `pull_request_target` run for the pull request and its current head commit. If two pull requests share a head commit, GitHub can show one result on both, so verify the run named for the pull request number before merging ([GitHub required check behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)).
- The pinned action reads only the first 30 pull request comments. If the signing phrase came after them, or the prompt does not appear, open a fresh pull request and sign there before other discussion.

Setup for a repository that uses this workflow:

1. Before the workflow reaches `main`, create the `cla-signatures` branch from `main` and seed the signature file with an empty `signedContributors` array. [Version 2.6.1](https://github.com/contributor-assistant/github-action/blob/ca4a40a7d1004f18d9960b404b97e5f30a505a08/src/setupClaCheck.ts) of the action fails when the file is missing.
2. In the repository's Actions policies, scope a **Restrict events** rule to this workflow and allow `pull_request_target` and `issue_comment`. GitHub enforces its public-repository default block on `pull_request_target` from 2 December 2026 ([default policy](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target)).
3. Require the `cla` check on `main` right after the merge, and reopen or update older pull requests to start their check.

## Live demo

- The check that `main` still points at the run's commit is a step of `deploy` and not a job before it. A job that `deploy` needs finishes before `deploy` waits in the concurrency group, so a run that then waited behind another deploy would publish an older commit ([`jobs.<job_id>.needs`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)).
- The `live-deploy` concurrency group sets `queue: max`. Without it, a later run replaces the pending one, whatever its commit, and the newest merge could lose its deploy to a rerun of an older commit ([`concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)).
- A deploy error does not prove that the new version is not live, because Wrangler can publish the version before it finishes setting up triggers.
- Wrangler rolls back the failing migration and keeps the earlier ones (`wrangler d1 migrations apply --help`, Wrangler 4.166.0).

### A migration that copies a table

A migration that copies a table drops the old table at its end, so the database holds two copies of every row until the file commits. A rename in place (`ALTER TABLE ... RENAME TO`) would avoid the copy, but it keeps the old CHECK constraint names, so the schema would differ from a database built fresh from the migrations ([SQLite ALTER TABLE](https://www.sqlite.org/lang_altertable.html)).

- Room. A migration that copies a table needs free room of about the size of that table with its indexes. In a local run that copied 500,000 thread comments, those took 224 MB, 1.3 times the bytes that `sum(length(body))` counts, and the database file grew from 224 MB to 445 MB on `node:sqlite` and on local D1. A D1 database holds at most 10 GB on Workers Paid and 500 MB on Free ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)), so the size that `wrangler d1 info threadsift-live` reports plus the size of the copied table must stay below the plan's limit. A container needs the same free room on the volume of its database.
- Time. D1 gives a query 30 seconds, and its docs say that a query that changes hundreds of thousands of rows will exceed its limits ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). Local D1 applied that file to the same 500,000 comments in about 6 s, against about 2 s for a run with nothing to apply.
- A table that other tables reference. D1 keeps foreign keys on inside a migration and offers `PRAGMA defer_foreign_keys = on` in place of `PRAGMA foreign_keys = off` ([D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)). `DROP TABLE` deletes the rows of the table first, and a deferred violation that still exists at the commit fails it ([SQLite foreign keys](https://www.sqlite.org/foreignkeys.html), section 5). On 2026-12-19, on SQLite 3.54.1, a copy filled as `__new_<table>` and renamed after the drop failed at its commit with `FOREIGN KEY constraint failed`, although every child row had its parent again. A copy set aside, the drop, a new table under the same name with its unique index, and then the fill committed with an empty `PRAGMA foreign_key_check`. Migration 0023 rebuilds `proposals` that way, because the five subject tables and `merge_runs` reference it with no action.

### Dry run of a migration

`node tools/migration-dry-run.ts` applies the pending migrations to a copy of a database and, with `--rollback`, checks that a rollback file gives the copy back.

- `--seed` takes the newest file of the migration folder as the migration under test. To test an older migration, pass `--migrations` with a folder that holds the files up to that one. With the baseline as the only file, there is no earlier schema to seed, so `--seed` needs a second migration.
- Equal results prove nothing about the files an Item stores.
- A container's database file is a valid source. D1 has none: `wrangler d1 export` refuses a database that holds FTS5 tables, and an export of single tables leaves out their indexes. On D1, check a rollback file with `wrangler d1 execute DB --local --file <sql file>` on a local database that applied the same migrations. D1 runs a file as one unit, so a failed statement leaves the database as it was.

### Names and variables

- The live Worker's environment `env.live` inherits `main`, `build`, `no_bundle`, `find_additional_modules`, `rules`, `assets`, `triggers` and `limits`. It names its own bindings and variables. It carries no `database_id`, because `wrangler d1 migrations apply --remote` looks the database up by `database_name` through the Cloudflare API. [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/) and [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/#inheritable-keys)
- The configuration sets `preview_urls` to `false` at the top level and in `env.live`, and keeps `workers_dev` on. Without the key, Version URLs follow `workers_dev`, and each of them serves its own Worker version with the live bindings, so a defect fixed in a later version stays reachable on the older one; Cloudflare Access does not guard them by default ([Version URLs](https://developers.cloudflare.com/workers/configuration/previews/)). The Worker also answers 403 to a request whose `Host` is not the host of `THREADSIFT_PUBLIC_ORIGIN` when that variable is set, for the API, `/share`, `/mcp` and page addresses that name no file, so the `workers.dev` address cannot reach the data of an Instance whose Access gate sits on a custom host. The static files of the web app still load there, because `run_worker_first` lists only `/api/*`, `/share` and `/mcp`. The trade-off is that an owner who sets the variable to a custom host loses the `workers.dev` address.
- `THREADSIFT_PUBLIC_ORIGIN` is a variable of the live Worker, set outside the configuration to its own `https://` origin. The deploy passes `--keep-vars`, because a deploy without the flag deletes every variable the configuration does not name ([wrangler deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/)). A deploy never deletes secrets. Never replace `THREADSIFT_SECRET_KEY` against existing encrypted data.
- Recovery. For a missing Worker, restore `threadsift-live` with its original `THREADSIFT_SECRET_KEY` before deploying. For a missing database, restore its data from a backup. For a missing Queue, recreate `threadsift-live-jobs` and its consumer binding. These are manual operations, because a deploy cannot decide which lost data or queued work is recoverable.

## Live check

- The Worker run saves no Provider: each Paste carries a caller-sent Digest, and `wrangler dev --local` runs no `ai` binding call. So it does not prove the HTTP and Workers AI executors, the scheduled handler, the `topic_overview` task, Try again or Related Items on the Worker. The container run proves the shared AI task code and the Claude Code executor, not the Worker's executors. Neither run presses Try again.
- The container run installs the Claude Code CLI with `--min-release-age=3`, the same 3-day rule as pnpm and Renovate. A release that breaks the executor therefore fails the next run after it ages in.
- The live spec uses the model `claude-haiku-5-5` to keep the check's use of the owner's subscription low.
- `CLAUDE_CODE_OAUTH_TOKEN` comes from `claude setup-token` on the owner's Claude subscription. Locally it comes from the owner's secret store. In CI it is a secret of the `post-merge` environment. The check for an empty token is part of `live:image` and not a separate task ordered with `before`, because devenv would run such a task in every run that builds the image, `smoke:container` included ([devenv tasks](https://devenv.sh/tasks/)).
- A plan at its usage limit answers the CLI with HTTP 429. The executor maps it to `provider-busy`, so Verify fails with that refusal and the Digest wait is never reached.

## X API probe

`devenv tasks run x-api:probe` sends one named probe to the X API with the owner's Bearer token, and its requests can spend the owner's X credit. Only the owner or the roadmap's orchestrator runs it, by hand, within the caps of [Spending](../../AGENTS.md#spending). Each probe answers a question that X's docs leave open:

| Probe | Question |
|---|---|
| S1 | Which names the API takes: `tweet.fields` and `note_tweet` from the docs pages, or `post.fields`, `note_post` and the `username` expansion from the OpenAPI document. Whether a usage read costs anything |
| S2 | Whether expanded users and quoted posts are billed |
| S3 | What a deleted, a protected and a suspended post return |
| S4 | Whether the X API reader publishes one Item on the container within its limits |
| S5 | The same on the Worker |
| S7 | The price and the duration of one batch compliance job, and the shape of its results |

Results of the probes of 2026-11-26:

- **S1** ran 3 times. The usage read (`GET /2/usage/tweets`) answered 503 in all 3, so its price is unknown; the first 2 runs ended there, before a lookup. In the third run both sets of names worked, and each answer used the names of its request. Its two lookups together cost 0.02 USD, the table price of one lookup of that post (1 post, 1 quoted post, 1 user), as billing each resource once per UTC day predicts. The photo added no charge that the balance can show. The lookup asked for `author_id` and `username` and returned 1 user for a post that quotes its own author, so the run does not show what `username` adds.
- **S2** ran once. The users and the quoted posts in `includes` are billed: the lookup without expansions moved the balance by 0.01 USD, one 0.005 USD post seen through the balance's 0.01 USD step, and the lookup with expansions (1 post, 1 quoted post, 2 users) moved it by 0.03 USD, its table price.
- **S3** ran once. Each lookup of a deleted, a protected and a suspended post answered 200 with an `errors` entry and no `data`, and none answered 404. The deleted post's entry is `resource-not-found`; the protected and the suspended post's entries are the same `not-authorized-for-resource`. The run cost nothing.
- **Balance reads** showed no cost: across the 5 runs every change of the balance matched the lookups' table prices within 0.01 USD. In 3 of 3 cases a balance read 60 s after lookups showed their charge; a shorter wait is not measured.

The outside facts behind the task's spend bounds:

- **Prices.** A post costs 0.005 USD and a user 0.010 USD per resource returned ([pricing](https://docs.x.com/x-api/getting-started/pricing)). X returns `total_balance` with 2 decimals, so a measured spend is exact only to 0.01 USD.
- **Assumptions.** A usage or balance read counts 0.200 USD, the highest charge on the pricing page, because the page does not price the [usage endpoints](https://docs.x.com/x-api/usage/introduction). The `username` expansion counts 4 users for each id, the author and the authors of 3 referenced posts, because the OpenAPI document does not describe it. The results above leave these counts in place, because the usage read's price and the bound of the `username` expansion are still not measured.
- **Worst case of a lookup.** A post can reply to, quote and repost, the three kinds of `referenced_tweets` in the [data dictionary](https://docs.x.com/x-api/fundamentals/data-dictionary), so a referenced-posts expansion counts 3 posts for each id.
- **One send for each request.** The task sends with Node's `https.request` and a new connection for each request. It does not use `fetch`, because Node's `fetch` sends a request again after a 421 on a reused connection, as the 421 step of [HTTP-network-or-cache fetch](https://fetch.spec.whatwg.org/#http-network-or-cache-fetch) in the Fetch standard asks.
- **Balance lag.** Each balance read after the first waits 60 s, because the balance may lag the requests.
- **A batch compliance job (S7).** X allows one active `tweets` job at a time ([integration guide](https://docs.x.com/x-api/compliance/batch-compliance/integrate)), so a job left by a killed run makes the next create answer 409. The job counts at 0.10 USD, the amount above which the probe stops for review.
- **Billing once a day.** X bills a post or a user once per UTC day ([pricing](https://docs.x.com/x-api/getting-started/pricing#deduplication)), and X calls this deduplication a soft guarantee. Run S5 on the same UTC day as S4. S2 and S3 need posts that nothing read earlier the same UTC day.

## Image

- Runner. The `image` job is pinned to `ubuntu-26.04` and not `ubuntu-latest`, so its kernel setting changes only when a Renovate pull request moves the pin and its `image` run passes ([runner image announcement](https://github.com/actions/runner-images/issues/14748)).
- Layer cache. On a fresh store, Podman takes the steps before the production dependency install from the registry cache and runs that install again even when the manifests are unchanged, because the step mounts files from another stage. A warm local store reuses the layer. With no change in the source, a build took 14.6 s on a fresh store that read the cache and 3.0 s on a warm local store (medians of 3 runs of `podman build --pull=never --jobs 0` on one host, 2026-11-30; the fresh store added `--cache-from` with a registry on the same host). A failed cache write fails publication. Rerun the image job once the registry is available.
- Visibility. A new package starts private and GitHub has no API to change that. The owner made `ghcr.io/kyanitehq/threadsift` public once in the package settings.

## Which build an Instance runs

An Instance reports no build. No route, screen or log line names a commit, and the image label `org.opencontainers.image.version` holds the release version, which every build between two version bumps shares. Read the build from outside. Every step below only reads.

### A container Instance that follows `ghcr.io/kyanitehq/threadsift:main`

1. Read the image digest. On the host, as the user that runs the container, run:

   ```sh
   podman image inspect "$(podman inspect <container> --format '{{.Image}}')" --format '{{json .RepoDigests}}'
   ```

   Take the `sha256:` value of the entry that starts with `ghcr.io/kyanitehq/threadsift@`. An image with no such entry did not come from the registry, and the next step cannot name its build.
2. Map the digest to commits:

   ```sh
   gh api --paginate '/orgs/KyaniteHQ/packages/container/threadsift/versions?per_page=100' --jq '.[] | select(.name == "<sha256:digest>") | .metadata.container.tags'
   ```

   Put the whole `sha256:` value in the placeholder. The `gh` login needs the `read:packages` scope ([List package versions for a package owned by an organization](https://docs.github.com/en/rest/packages/packages#list-package-versions-for-a-package-owned-by-an-organization)). Keep `--paginate`: each build writes several package versions, so one page of 100 reaches back only a few builds.
3. Read the tags. Each `sha-<commit>` tag names a commit whose `image` job pushed this image. Ignore `main` and the bare 64-character hexadecimal tags, which are layer cache entries that `--cache-to` writes. A docs-only commit gets no `sha-` tag when the run of the commit before it had succeeded before the push (otherwise the full gate runs and it can get one), and neither does a commit whose `image` job skipped its steps because `main` had moved on.

   A digest can carry several `sha-` tags. The build reads and writes that layer cache in the same repository, and a commit that changes nothing the build reads (the Containerfile, the image build flags in `devenv.nix` and the files it copies) reuses every layer, so its image keeps the digest of the last image built before it. A build without the cache can give another digest for the same files, because layers keep file times: two builds of one context that differed only in a file's time gave two digests (`podman build --no-cache`, Podman 6.1.4, 2026-12-20).
4. To learn whether the image holds a change, run `git merge-base --is-ancestor <commit of the change> <oldest commit among the tags>`. Exit code 0 means it does. Use the oldest commit, because the others change nothing the build reads. A change that touches nothing the build reads is in no image.
5. Cross-check the commit against the database. The container keeps its database in `$DATA_DIR/threadsift.db`. Read the newest migration name that the Instance applied, read-only ([`DatabaseSync` options](https://nodejs.org/docs/latest-v26.x/api/sqlite.html), `readOnly`, for the Node 26 of the Containerfile):

   ```sh
   podman exec <container> node -e 'const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(process.env.DATA_DIR + "/threadsift.db", { readOnly: true }); console.log(db.prepare("SELECT name FROM d1_migrations ORDER BY name DESC LIMIT 1").get().name)'
   ```

   Then list the newest migration of the commit:

   ```sh
   git ls-tree --name-only <commit>:migrations | grep '\.sql$' | tail -n 1
   ```

   A container that runs that commit applied all its migrations at start, so the two names match. An older name in the database means an older build than that commit. A newer name means a newer build, or a database that a newer build migrated before a rollback ([Rollback](#rollback)). The digest from steps 1 to 3 stays the authority. A match bounds the build and does not name it, because every commit without a migration shares the newest name.

### The live demo Worker

The build is the commit of the newest run of the gate workflow on `main` whose step `Migrate the live database and deploy the live Worker` succeeded. Read it from the runs, because a local command against `--env live` is forbidden ([Live deployment guard](../testing.md#live-deployment-guard)).

```sh
found=
for id in $(gh run list --repo KyaniteHQ/threadsift --workflow gate.yml --branch main --event push --limit 20 --json databaseId --jq '.[].databaseId'); do
  sha=$(gh run view "$id" --repo KyaniteHQ/threadsift --json headSha,jobs --jq '.headSha as $sha | .jobs[] | select(.name == "deploy") | .steps[] | select(.name == "Migrate the live database and deploy the live Worker" and .conclusion == "success") | $sha')
  [ -n "$sha" ] && { echo "$sha"; found=1; break; }
done
[ -n "$found" ] || echo "no successful deploy step in the newest 20 runs"
```

Read the step and not the `deploy` job. The job also succeeds when `main` moved on before it started, and then it skips the deploy step. The step succeeds only when the deploy script saw Wrangler deploy and `/api/session` answer 200. The commit answers "does it hold the change" as in step 4 above. Four limits apply:

- A deploy that is queued or running does not count yet, so the commit can lag a merge that landed minutes ago. Compare it with the tip of `main`.
- A docs-only push whose previous run had succeeded runs no deploy, so the tip of `main` can be ahead of the build by docs commits alone.
- A failed step can still be live, because Wrangler can publish a version before it finishes ([Live demo](#live-demo)).
- A deploy from the dashboard or the CLI, and a `wrangler rollback`, change the version without a run ([Rollback](#rollback)).

## Releases

- A moving image tag stays when a newer stable tag in its range exists. A stable tag counts as newer from the moment it is pushed, so a stable tag whose run fails blocks the moving tags of every older tag whose `plan` job runs after the push, until it is deleted. Delete it, fix the cause on `main`, and tag again; the plan reads the changelog at the tagged commit, so a fix needs a new tag anyway.
- A stable release takes its notes from its own section of the root changelog, and a release candidate from `## Unreleased`, because the changelog keeps every change since the last stable release there until that release is cut.
- The publish job creates the GitHub Release as a draft and publishes it only after the draft lists every file, because the repository uses immutable releases, so a published release takes no new file ([gh release create](https://cli.github.com/manual/gh_release_create), Immutable Releases).
- Rerun only the failed jobs of a release run, never all jobs. A new build pushes new digests, and the publish job then refuses to point the version tag, which never moves, at them.
- The `plan` job decides once what the tag moves, from the tags in its clone. The `publish` job follows that answer and the notes the `plan` job saved, so a rerun of `publish` repeats the same plan, and `publish` installs no package while it holds a write token. A stable tag pushed after the `plan` job ran is not in that plan, and no step of `publish` compares the two. A rerun of `publish` for the older tag then moves the moving tags and the `release` branch to the older tag when the run of the newer tag has not published, and stops at the `release` branch check when it has. Before a rerun of `publish`, check that no newer stable tag exists.
- A release tag is `v<X.Y.Z>` or `v<X.Y.Z>-rc.<N>`, and `parseTag` is the only reader of that form: `tools/release.ts`, the `plan` job and the `newest` job of the stores workflow all use it. The `release` workflow starts on every `v[0-9]*` tag, so a tag with any other suffix, such as an earlier proof tag, fails its `plan` job before the build and publishes nothing.

Verified on 2026-11-17 with two tag runs ([first](https://github.com/KyaniteHQ/threadsift/actions/runs/44159949236), [second](https://github.com/KyaniteHQ/threadsift/actions/runs/44164286715)): `docker buildx imagetools inspect` showed both platforms and two attestation manifests, the native arm64 start checks answered 200, the fast-forward push advanced `release` to the tagged commit's direct child, and an [ordinary main run](https://github.com/KyaniteHQ/threadsift/actions/runs/44162780681) left it unchanged.

### Extension stores

- The submit command uploads the Chrome CRX itself and calls `wxt submit` for Firefox only. `wxt submit` cannot upload a CRX, because its Chrome v2 upload sends the file with no extra header and the package has no option for one (`ChromeWebStoreV2.submit`, `publish-browser-extension` 6.2.0).
- The `stores` job uploads only for a stable tag that no newer stable tag follows, because a store refuses a version below the one it holds. A newer stable tag can arrive after the `plan` job decided, so the job asks `origin` again before it signs. A tag that is no longer the newest ends the job green with a line in its summary, and no step signs or uploads. The submit command still refuses such a tag, which covers a tag pushed after that question, and that run ends red with nothing uploaded. Firefox also refuses a version number it already has, so the command leaves out a store that already holds the version.
- Neither store publishes at once. Chrome reviews every upload, "within a few days, but it can take up to a few weeks" ([review process](https://developer.chrome.com/docs/webstore/review-process)). Firefox signs and publishes within 24 hours, or later when it picks the upload for a manual review ([signing and distribution](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/)). So the job promises that each stable release is submitted to both stores in its run, not the day the stores show it.
- Chrome allows 6 cancels a day, and a cancel loses the newer review, so the command cancels a pending review only when every version of it is older than the upload.
- Chrome's `fetchStatus` shows a draft's upload only as `lastAsyncUploadState` for 24 hours, never names the draft's version and gives no upload time. So the job stops on an upload of the last 24 hours, and a second Chrome release within 24 hours of the last upload waits. After such a stop, or a failed upload or submission, discard any draft on the Dashboard's Package tab and rerun the job 24 hours after the failed run.
- **By hand, by the owner:**
  - The Chrome developer registration with its fee and 2-step verification.
  - The first upload with the Store listing and Privacy tabs, because the Chrome API cannot create an item.
  - The Google Cloud project, and adding its service account's email in the Chrome Developer Dashboard.
  - The Firefox Add-ons account, its first listing and its API credentials.
  - The Chrome visibility.
  - A change of the Verified CRX uploads key on the Package tab, which the store's support makes ([Verified CRX uploads](#verified-crx-uploads)).
  - Every answer to a reviewer.
- **The first listing.** The first listing in both stores is version `0.9.0`, uploaded by hand before `v1.0.0`, so the stores' slower first review ends before release day. When Chrome still reviews `0.9.0` at the `v1.0.0` tag, the workflow cancels that review and submits `1.0.0`.
- **Refusal check.** The release workflow's `chrome_refusal_check` input uploads the signed CRX of the version the store already holds, because that is the only upload the store must refuse. It uses the Chrome zip of `main`, so it runs before `main` moves to the next version. An inconclusive answer leaves open the claim that the store refuses a duplicate version, and the first signed release then settles it.
- **Environment.** `extension-stores` lets only `v*` tags and the default branch deploy, and it has no required reviewer, so a release needs no click. Create it with those rules before the first run that names it, because a run that names a missing environment creates it with no protection rules ([Managing environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)). A manual run on a `v*` tag would run that tag's code with the environment's values and skip the check that the tag's commit is on `main`, so neither job runs for it. Protect `v*` tags with a tag ruleset as well, because the environment admits every `v*` tag ([rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)).
- **Chrome sign-in.** Chrome's API accepts a service account, and a short-lived token by impersonation ([service accounts](https://developer.chrome.com/docs/webstore/service-accounts)), so the environment stores no Chrome service-account key. The key secrets are only a fallback for a store that refuses the short-lived token. The manual dry run of 2026-12-05 on `main` (run 47502137753) read the Extension's state from the store with this token, and the refusal check of 2026-12-07 ([run 47765856522](https://github.com/KyaniteHQ/threadsift/actions/runs/47765856522)) read the store's state and uploaded with it. No run has published with it yet.
- **Firefox add-on id.** The Add-ons API v5 add-on and version routes take an add-on id, slug or guid ([Add-ons API](https://mozilla.github.io/addons-server/topics/api/addons.html)). `wxt submit` strips the braces of a guid, and Firefox Add-ons looks a guid up only in the braced form ([`Addon.get_lookup_field`](https://github.com/mozilla/addons-server/blob/a2900ac9c4fef3c99ba06849f3754e930c2d6894/src/olympia/addons/models.py#L1993-L2003)), so `FIREFOX_EXTENSION_ID` holds the numeric `id` that the add-on detail route answers.

### Verified CRX uploads

The store's Verified CRX uploads setting (Package tab of the Developer Dashboard) makes it refuse every package update that is not a CRX signed with the registered key, which neither the owner's Google account nor the service account holds ([Protect package updates](https://developer.chrome.com/docs/webstore/update#protect-package-updates)). The release workflow signs every Chrome upload this way.

- **Signing step.** The signer is the only process that reads the key, and it starts no process.
- **Verification.** The CRX is kept in no artifact, because the repository is public and any signed-in GitHub user can download an artifact, which would hand out a signed build before its release.
- **Upload.** The command sends the CRX with the headers `X-Goog-Upload-Protocol: raw` and `X-Goog-Upload-File-Name: <name>.crx`, which [Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api#upload-a-package-to-update-an-existing-store-item) names for the v2 `upload`. The v2 `upload` reference does not mention a CRX, and the "Protect package updates" page is dated 2020-12-03, so that guide is the current source.
- **The key.** One 2048-bit RSA key. Its PEM is the secret `CHROME_CRX_SIGNING_KEY` of the environment `extension-stores`, and a copy is in the owner's secret store. It is in no repository and not in the owner's Google account, because anyone who can reach the Developer Dashboard through that account could otherwise publish.
- **The public key.** [The Extension's public key file](../../extension/store-public-key.pem) holds the public key that the store's form received.
- **Opt in.** The item is opted in since 2026-12-07 with [the public key file](../../extension/store-public-key.pem). The opt-in waited until the signing step was on `main` and its dry run passed, because an opted-in item takes no update that is not a signed CRX. [The refusal check of that day](https://github.com/KyaniteHQ/threadsift/actions/runs/47765856522) uploaded the signed CRX of 0.9.0, the version the store holds, and the store refused it for its version.
- **A lost or replaced key.** Without the secret and its copy no update can be uploaded. The store's support replaces the key, which takes up to one week ([Protect package updates](https://developer.chrome.com/docs/webstore/update#protect-package-updates)). After support confirms, commit the new public key and set the new secret in the same change, and the next dry run shows the new SHA-256.

### Store status

The daily status run takes the newest stable tag on `origin` with `parseTag`, so a release candidate or a proof tag is never the tag it expects. It fails when a store's public version is not the tag's version 21 days or more after the tag's date, because Chrome's line for contacting support is three weeks ([review process](https://developer.chrome.com/docs/webstore/review-process)). Both stores also mail the owner about a rejection. GitHub turns a schedule off after 60 days without activity in a public repository ([`schedule`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)).

### Versions and the release pull request

- A patch release holds fixes only and never a migration, so an image tag such as `1.4` is always safe to follow.
- After the release pull request merges, the owner tags the squash commit and pushes the tag, which starts the release workflow.
- The release branch is `release-v<version>` and not `release/v<version>`, because Git refuses that name beside the `release` branch.

### Changelog

The root changelog holds the release notes, written by hand under `## Unreleased` as each change lands. A release's notes open with two or three plain sentences, then "Before you update" (migrations, the rollback floor, manual steps, the Extension and bot versions this Instance expects), then Added, Changed, Fixed and Security. Changes to the bot's files also go into the bot changelog, which the bot's own release cuts.

## Moving a database onto the baseline

`migrations/0000_baseline.sql` replaces the 29 migrations `0000_schema.sql` to `0028_x_reader_grok_cli_removed.sql`. A database built from it and a database built from the 29 files hold the same schema and the same seed rows. On 2026-12-10, a fresh build of each, on `node:sqlite` and on local D1, returned the same 130 rows from the query of step 2, the same 3 `sqlite_sequence` rows (`agent_tokens`, `log_entries` and `mirror_notes`, each at 0), and equal rows in every table apart from `database_identity.value` and `log_start.started_at`, which each database generates when it is created.

A database that applied the 29 files already holds that schema, so it needs no migration and only its `d1_migrations` ledger changes. With the old ledger, the first start applies the baseline and fails at its first statement with `table "agent_tokens" already exists`: the container exits, and `wrangler d1 migrations apply` fails, so the deploy stops before it publishes the Worker. The baseline has the name `0000_baseline.sql` and not `0000_schema.sql` so that no old ledger row can match it.

Do these steps before the new build runs on the database. For a container, finish them before the new image starts. For Cloudflare, finish them before the deploy that carries the baseline: the live demo's `deploy` job applies the migrations on each push to `main` that holds more than docs, so it moves before the baseline merges. After step 4 moves the live demo's ledger, that job on any other push that holds more than docs finds the 29 old files pending and fails at the first `CREATE`. Land no other such change on `main` between step 4 and the merge of the baseline, and merge the baseline at once after step 5.

Run the steps from a checkout of the commit that adds `migrations/0000_baseline.sql`; `git log --diff-filter=A --format=%H -1 -- migrations/0000_baseline.sql` prints it. Step 2 builds its scratch database from every migration of the checkout, and step 5 expects none pending, so a checkout with a later migration fails both. A later release applies its own migrations after step 6.

The D1 commands name the binding `DB` of the top-level `wrangler.jsonc`, the database that `pnpm run deploy` migrates and publishes to, so a copy's owner uses them as written. The live demo's database is `threadsift-live` in the `live` environment: for the live demo only, add `--env live` to each `wrangler d1` command. Before step 4, run `pnpm exec wrangler d1 info <database_name>` with the `database_name` of the `DB` binding, and check that its `uuid` is the database that the Instance's Worker binds in the Cloudflare dashboard, because a command that reaches another database rewrites that database's ledger.

1. **Check the precondition.** The ledger lists exactly the 29 old names. `SELECT count(*), min(name), max(name) FROM d1_migrations` returns `29`, `0000_schema.sql` and `0028_x_reader_grok_cli_removed.sql`, and the names equal the output of `git ls-tree --name-only "$(git log --diff-filter=A --format=%H -1 -- migrations/0000_baseline.sql)^:migrations/" | grep '\.sql$'`. A database that lists fewer names runs an older release. Update it to the last commit before the one that adds `migrations/0000_baseline.sql`, so the 29 files apply, and then start here.
2. **Compare it with the baseline.** Build a scratch database from the baseline: `sqlite3 baseline.sqlite < migrations/0000_baseline.sql`, or for D1 `pnpm exec wrangler d1 migrations apply DB --local --persist-to <folder>`. The `sqlite3` must be 3.42 or newer, because the baseline seeds `log_start` with `unixepoch('subsec')` and an older `sqlite3` fails at that row. Read both databases with this query and compare the output; the outputs must be equal. The query reads the schema only, so a database that holds rows compares equal to a fresh one.

   ```sh
   QUERY="SELECT type, name, tbl_name, sql FROM sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' AND substr(name, 1, 4) <> '_cf_' AND name <> 'd1_migrations' ORDER BY 1, 2"
   ```

   For a container, run `diff <(sqlite3 baseline.sqlite "$QUERY") <(sqlite3 <copy of the database file> "$QUERY")`. For D1, run `pnpm exec wrangler d1 execute DB --json --command "$QUERY" | jq -S '.[0].results'` once with `--local --persist-to <folder>` and once with `--remote`, and `diff` the two outputs.
3. **Stop every writer, then back it up.** Stop every writer: for a container, stop it; for a Worker, stop its HTTP requests, its Queue consumer and its cron trigger. Keep them stopped through step 5. For a container, run `sqlite3 <database file> "VACUUM INTO '<backup file>'"`. For D1, run `pnpm exec wrangler d1 time-travel info DB` and write down the bookmark ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)). Then read the row counts with `SELECT (SELECT count(*) FROM items) AS items, (SELECT count(*) FROM digests) AS digests, (SELECT count(*) FROM highlights) AS highlights` and write them down.
4. **Replace the ledger rows with the baseline name.** Save these two statements as `baseline-ledger.sql`:

   ```sql
   UPDATE d1_migrations SET name = '0000_baseline.sql' WHERE name = '0028_x_reader_grok_cli_removed.sql';
   DELETE FROM d1_migrations WHERE name <> '0000_baseline.sql';
   ```

   For a container, run `sqlite3 -bail <database file> "BEGIN" ".read baseline-ledger.sql" "COMMIT"`. For D1, run `pnpm exec wrangler d1 execute DB --remote --file baseline-ledger.sql`. The `UPDATE` renames the newest row and keeps its `applied_at`, so the rule in [Rollback](#rollback) that the live deploy rolls back only to a deployment after the newest D1 migration still holds.
5. **Check the result.** The ledger holds one row, `0000_baseline.sql`, and the row counts equal those of step 3. For a container, `node tools/migration-dry-run.ts <copy of the database file>` prints `applied: none`. For D1, `pnpm exec wrangler d1 migrations list DB --remote` prints `No migrations to apply!`.
6. **Start the new build.** Let the writers run again once it has started.

An older container image lists the 29 files, so on a moved database it applies `0000_schema.sql` and exits at its first start. `pnpm run deploy` or `wrangler d1 migrations apply` from an older checkout fails the same way. A Worker that `wrangler rollback` restores to an earlier version still serves a database that only moved onto the baseline, because a rollback runs no migration and the move changes no schema. Once the migrations after the baseline have run, that rollback needs the database from before them ([Rollback](#rollback)). To undo the move, restore the backup of step 3: copy the backup file over the database file, or run `pnpm exec wrangler d1 time-travel restore DB --bookmark <bookmark>`. A restore loses every write made since the bookmark, the new build's included.

## Rollback

The container can run an older image tag. Cloudflare can restore an older Worker version with `wrangler rollback`. Neither undoes a migration.

- The live deploy rolls back only to a deployment that postdates the newest D1 migration. D1 records whole seconds, so a deployment in the same second cannot qualify.
- Dashboard and CLI deploys bypass the `live-deploy` concurrency group. Keep manual deploys out of the period from the deploy job's final history check until `wrangler rollback` finishes, because Wrangler cannot make its write conditional on the current deployment.
- An older container image, or a deploy from an older checkout, fails on a database moved onto the baseline, and a Worker rollback to an earlier version serves a database that only moved onto the baseline, because the move changes no schema ([Moving a database onto the baseline](#moving-a-database-onto-the-baseline)). After a later migration, the next paragraph applies.

An older build cannot write the rows of a table whose migration added a `NOT NULL` column or a key. After such a migration, a rollback needs data from before it:

- Worker. Use D1 Time Travel to a minute before the migration ([Export, backup and restore](export-backup-and-restore.md)). Writes after that minute are lost.
- Container. Copy the database file before the upgrade.

A migration that renames or drops a table, column or trigger that an older build uses needs the same rollback, because that build fails on each read or write of it. Migration `0004_search_folded.sql` is staged so that it is not of this kind: it keeps `search_index` and its insert and delete triggers beside the new `search_words`, so the previous build keeps reading and writing parts, and it finds every part in its own index, also a part the new build wrote. A part the previous build writes while it serves the migrated database has no folded text. The new build answers search with 503 until its sweep folds it. After a rollback, the previous build's Related Items job searches by its own rule, so it deletes a link that only the new rule found (`cooperate` against a title with a soft hyphen) when it picks for that Item, and the new build weighs it again only when it next picks for that Item ([Deploying beside the previous release](database-and-search.md#deploying-beside-the-previous-release)). A migration that narrows a CHECK constraint needs a schema undo, because an older build can save a value the new CHECK refuses; the data changes of such a migration stay.

To undo the schema of a migration that has a rollback file, stop every writer first. On a container, run the file in one transaction with `sqlite3 -bail <database file> "BEGIN" ".read <rollback file>" "COMMIT"`; on D1, run `wrangler d1 execute DB --remote --file <rollback file>`. A schema undo by hand must also delete the migration's row from `d1_migrations`, or the next update does not apply the migration again. [Dry run of a migration](#dry-run-of-a-migration) checks a rollback file.

- Across the first start on a build that seals secrets as `v2`, an older build cannot open the re-sealed values, so each saved secret reads as unreadable. Save each secret again in Settings, or restore the database from before that start.
