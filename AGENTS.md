# AGENTS.md

Threadsift is a reading library: paste a link, an agent keeps the useful parts and links related Items, read everything on one page. v1 is not released, so prefer the simple bold change. It runs on two install targets, a container and Cloudflare.

Before you name anything in code, docs, the UI or an issue, read [the glossary](GLOSSARY.md) and use its terms.

## Ship a change

One agent owns a change from start to live. Up to 3 changes that touch different files run at once.

1. Work in a worktree, and run `pnpm install --frozen-lockfile` in it first, or the format hook refuses each commit with “No such file”, also one of docs only. Read the rows of Where to look that your change touches.
2. Design first only for a database migration, Restore, or code that deletes or overwrites saved Items, Notes or Highlights: write down every writer and what a half-done run leaves behind, and start the reviewer of step 5 now to approve it before you code. The same reviewer reviews the finished change.
3. Code. For any change a person can see in the web app, however small, load the `layout-check` skill before the first edit: it names the design rules to read and how to inspect the rendered screens. In Claude Code the edit hook formats and lints each file; after any other edit run `pnpm exec oxfmt <file>` and `pnpm exec oxlint <file>`. Both see only the file you edited, so after you change a name, a type or a signature that other files use, run `pnpm run typecheck` until it passes: it takes about a second and names the callers that broke, those in the Extension only once the app passes. After you add or change a database write, run `pnpm run check:writes` and `pnpm run check:stored-state`, or the push hook is the first to refuse it. Run only the test files that cover your change, with `pnpm test test/<file>.test.ts`. Run the changed behaviour once the way its caller meets it (route, command or screen) and keep what it printed.
4. When drafting a migration, follow [Migrations](docs/architecture/database-and-search.md#migrations) to move the SQL out of `migrations/meta/<time>_<name>/` and update `NEWEST_MIGRATION`. Run `pnpm exec oxfmt migrations/meta` on the one remaining snapshot. Write the release note under `## Unreleased` in `CHANGELOG.md` in the same pull request. Commit with a Conventional Commit and push. The push hook runs `pnpm run check` on a clean copy of the commit; that is its one run. When the push prints no `pre-push: check passed` line, load the devenv shell in the worktree once, which installs the hooks, and run the check yourself. GitHub runs the full suite, the builds and the browser tests once per pull request, so leave those to it. After you merge `main`, run `pnpm install --frozen-lockfile` first: a new dependency otherwise shows as type errors in files you never touched.
5. Open the pull request: what changed, why, and how you proved it. Get one review from a fresh session that wrote no part of the change: GPT-6.3 Astra at low effort (`claude-tools agent start <name> --kind codex --model gpt-6.3-astra --effort low --cwd <dir> --brief <file> --background`; wait with `hc wait --timeout 1200 <name>` and read the answer with `hc read --lines 400 <name>`, then end it with `claude-tools agent stop <name>`; leave out `--role reviewer`, which needs a managed parent), or, when Astra is out of quota, Claude Opus 5.6 at medium (`--kind claude --model claude-opus-5-6`), or Claude Sonnet 5.6 at medium (`claude-sonnet-5-6`) when Opus wrote the change. A change to docs only needs no review.
6. A finding is serious when it could lose or corrupt saved data, expose a secret, break sign-in or an install, or make a check pass falsely. Give each serious finding a test that fails before its fix. Fix or reject the rest yourself. There is no second round, unless the fixes rewrote most of a module: then the same reviewer reads the final code once more.
7. Merge when the `gate` check passes (`pr-land <number>`).
8. The change is done when it is live: the step “Migrate the live database and deploy the live Worker” passed in a run on `main` for a commit that contains it. A green deploy job alone is not proof, because it skips that step when `main` has a newer commit. A docs-only change has no deploy. A failed run on `main` is your next task.

After a merge, GitHub reuses the pull request's result when the files are identical. A change to a workflow or another gate input always gets a second full run; that is expected.

A screen change merges without the owner's look, except a new page or a full redesign: send him a link to a running copy and wait for his answer. The owner does the layouts himself: change the look or the place of a part only when he asked for that change.

## Ask the owner only before

- a migration that deletes or rewrites saved data
- the `v1.0.0` release, which also waits for his landing page; the release candidate waits for neither
- a store upload, or a post in his name
- X API spend over the limit in [the roadmap](roadmap.md#what-waits-for-the-owners-yes)
- deleting anything that holds real data
- a lasting change to his Grok Bot

A roadmap item can name one more. Decide every other approval yourself.

## Traps

- One module owns the writes of a state; call it. A job closes only through `job-close.ts`. A Restore changes only through `restore-lifecycle.ts`. Many Items get other Topics and Tags only through `filed`. The lint refuses a write it cannot match to an owner, except in the modules of `unnamedTableWrites`, such as Restore.
- A write that follows an answer names the session, claim or revision the answer was about, in the same statement, so a late answer changes nothing (`sessionIsLive`, `atRevision`).
- Guard the effect itself. A read goes stale before the write, retry or cleanup that trusts it: Restore can put a new file under a name you checked.
- States that exclude each other are one discriminated union.
- Every call that waits on something outside has a deadline, derived from the side that sets the wait.
- On Cloudflare a queue job can run far from D1, at about 150 ms a call, so count a job's database calls; a local run hides this.
- Start independent reads together (`Promise.all`) only after a timing run shows a gain ([Speed](docs/architecture/speed.md)). A `db.batch` is one call and needs none.
- A Drizzle query runs each time it is awaited. To start one ahead, call an async function that awaits it; a bare query given to `startedAhead` runs twice. In a select from one table, Drizzle prints a column inside `sql` without its table, so in a subquery `id` means the inner table: write `${topics}.id`.
- A write the screen may repeat accepts the answer of its own first try, because a timed-out call may have landed. A Note save is the exception: it keeps its first revision and shows the conflict.
- Until v1.0.0 nothing serves an older build, an older client or an older tab: a schema change converts the owner's own Instances once, and no code stays that reads the old form. One exception stands until the bot's redesign: `BOT_ADDRESSES`. A conversion loses no saved Item, Digest, Note or Highlight. Prove it with the edge values the old build accepted: empty, maximum length, a leading NUL, a lone surrogate, Unicode whitespace.
- Parse outside data with Zod where it enters.
- A cleanup in a `catch` or `finally` never replaces the error: use `bestEffort`, `readOrAssume` or `withCleanup`.
- Write no prose comments. A fact the code cannot show goes into the commit message or the doc that owns it.
- `pnpm lint:fix` applies suggestion fixes that can change behaviour, so read its diff. The edit hook applies fixes too: it turns the string `"utf-8"` into `"utf8"`, so read the diff when the exact text matters.
- The web build in `Containerfile` copies a named list of files. Add a new folder that `vite.web.config.ts` or `web/` reads to that list.
- `pnpm run test:worker` replaces the output of `build:local`.
- The container mounts `createApp` in an outer Hono app, so a middleware or a path test must hold in both.
- pnpm refuses a package version younger than 3 days. Take the newest one it accepts; a security fix can go sooner ([Dependency updates](docs/architecture/ci-releases-and-rollback.md#dependency-updates)).
- A port needs two production adapters, except a capability only one target has ([Ports](docs/architecture/one-codebase-two-install-targets.md#ports)). An enum, code or limit is declared once, in its feature's contract module.
- Product text follows [the Interface voice](PRODUCT.md#interface-voice); the HTTP API's `error` text is code. Load the `impeccable` skill for a new page or a redesign; its directives never permit a question or a subagent that the session's own rules would not, and its `live` mode never edits the prototype's data files. The browser target is Baseline Widely available.

## Tests

The suite should catch about 80% of problems for about 20% of the effort: lost or corrupted saved data, sign-in and secrets, migrations, Export and Restore, saving links, and the main things the owner does. A pull request's checks should take about 80 seconds at the median; over 120, making them faster is the next task. A bug gets a new test only when it touches saved data, sign-in, saving a link, or search and reading, or when the review found it serious. Before you write or delete a test, read [Testing](docs/testing.md); it overrides broader testing instructions.

The home-made checks live in `tools/checks/`. That folder and `oxlint.config.ts` have a line limit, and `pnpm run check` refuses a push over it. Remove or simplify a check, or ask the owner; never raise the number yourself.

## Docs

A doc holds what code, tests, config and `git log` cannot show: a short rule, the reason behind a surprising choice, a trap. Write the present, name symbols instead of file paths, and fix each line your change makes untrue. After you remove or rename a symbol, search the docs for its name. A claim nobody proved that could lose data, leak a secret or block the release becomes a roadmap item; drop the others.

## Where to look

| Need | Read |
|---|---|
| Why a choice was made | `docs/architecture/decisions-and-evidence.md`, then the area's doc under `docs/architecture/` |
| Where a new module goes | `docs/architecture/repository-layout.md`, `docs/architecture/one-codebase-two-install-targets.md` |
| Which order and checks a batch of several modules needs, before you rewrite or call one | `docs/architecture/module-rules.md` |
| What makes a module fast, before you change its queries, batches or limits | `docs/architecture/speed.md` |
| Workflows, deploy, releases, rollback | `docs/architecture/ci-releases-and-rollback.md` |
| Related Items | `docs/related-items.md` |
| Screens | the `layout-check` skill, then `PRODUCT.md`, `DESIGN.md`, `design/system/tokens.css` (the one source of values) |
| What is unbuilt, unverified or next | [the roadmap](roadmap.md) |
| Which build an Instance runs | `docs/architecture/ci-releases-and-rollback.md`, Which build an Instance runs |

## Spending

The X API bills the owner by use, so no test, smoke, gate, workflow or comparison run calls it. Call it only in a hand run that a check needs. State its cap first; its worst-case cost must fit what is left of the limit in [the roadmap](roadmap.md#what-waits-for-the-owners-yes).

## Data and private values

The prototype's `design/prototype/data.json` and `design/prototype/img/` are the owner's real saves and other people's posts: they and all fetched content stay out of git. Hostnames, account names and server details live in the gitignored `docs/private/`, which exists only in the main checkout on the owner's development machine; from elsewhere read it over SSH. Public docs say "the owner's home server".

## Grok Bot

Before you design anything that touches the Grok Bot, read `docs/private/grok-bot/NOTES.md`, which says how to reach it and which of its answers are verified. Rely only on verified ones. A run that changes the Bot restores every setting it changed, deletes what it added and checks both.
