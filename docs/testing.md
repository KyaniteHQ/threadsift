# Testing

Read this page before you write, change or delete a test. It overrides broader testing instructions.

## Policy

- Tests run the real code on a real database and real runtimes. Use no mocks, stubs, fakes, replayed network exchanges or test-only seams in place of production behaviour. A vendor's own local runtime (`wrangler dev` with local D1, R2 and Queues, Podman, Chromium) counts as real.
- A test may capture warnings, control the clock, pass a captured response body to a parser, and wrap a real function to read its arguments or count its calls, when only that shows the requirement.
- Prove a change by running the real program the way its caller does, and keep the command and its output as the artifact.
- Prove a bug fix with one reproduction that fails before the fix and passes after it.
- Fix the cause of a flaky run in the test, because a retry or a sleep hides it.
- Write a new test only when the owner asks for one. An assertion or a request added to an existing case, because the change alters what that case covers, repairs that case and needs no question; a new case or a new test file needs the owner's word. A change to a requirement that a core test or a smoke test names updates that test.

## Commands

- `devenv tasks run ci:gate` is the gate without the browser smoke. `devenv test` is not the gate, because it starts the dev `processes`.
- `pnpm test N` runs the core tests in `N` shards. When shard `i/N` fails, run it with the same `N` to reproduce its layout; `pnpm test 1` checks that all files can share one process. On 2026-11-21 on a 16-core machine, the default run took about 30 s and `pnpm test 1` took 237 s.
- `devenv tasks run x-api:probe` spends X API credit; only the owner or the roadmap's orchestrator runs it, by hand ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#x-api-probe)).

## Core tests

Each file states the requirement it proves. Files in a shard share one process, so each file closes its resources, restores process globals and keeps its own mutable fixtures.

A core test reaches no host on the internet, with three exceptions:

- A test that stores an X thread through an intake answer lets the `x_verify` job ask X's public oEmbed endpoint (`publish.x.com`) for the post.
- The fetcher plug-in test looks up `www.reddit.com`.
- The release test "passes on the files of the repository" runs `tools/bot-release.sh check` on the real clone. When the clone lacks the tag that `SKILL.md` pins, the script asks `origin` with `git ls-remote`, and a failed lookup fails the check.

Every other host is reserved (`.test`, `.invalid`), the machine's own, or a refused local port. No core test reaches a working Provider. The suite passes with only the loopback interface up (`unshare -rn`) while the clone holds the tag that `SKILL.md` pins.

**The machine's own host name.** Two tests use `ownRefusedHostName`, so the machine needs a name other than `localhost` or a name under `.localhost`, and every address it resolves to must be non-global or assigned to one of the machine's interfaces. A loopback entry for the name in `/etc/hosts` is enough.

**Where a test calls code directly.** Use the route when the caller can supply the input and observe the result there. Call production code directly only for one of these:

- **Literal input**: parsers, result schemas and selection rules, to check limits, ordering and refusals that a request or a live service cannot reliably supply.
- **Adapters the routes do not reach**: the Node adapters and the Worker's fetch, started on a loopback server, a temporary folder or a migrated database. The repository's own tools run as real child processes on temporary files.
- **External calls**: a step that would contact Reddit, X or a short-link service is driven through the real database instead.
- **Intermediate states and races**: stage the competing writes on a real database when a request hides their order.

## Browser smoke

- **Deadline.** Playwright gives the scenario 360 seconds on both install targets. A local run of `devenv tasks run smoke:worker` or `smoke:container` must finish in 270 seconds or less, setup included, to leave a quarter of the deadline. On 2026-12-06 on a loaded workstation (load average 5 to 20) the Worker task took 279 and 292 seconds and the container task 245, and the scenario alone took 345 seconds at a load average near 20, so the budget holds only on a quiet host.
- **Images.** Each checkout builds and serves its own image and port, derived from its path. Two checkouts can pick the same port (about 1 in 10,000), and the second run then fails to start. A removed worktree leaves its tagged image behind: list them with `podman images --filter reference='localhost/threadsift:smoke-*'` and remove the ones you no longer need with `podman rmi <image>`.

## Live check

The live check reaches the internet. Run it by hand before a release; it blocks neither a pull request nor the deploy. The Worker run calls no model, because its Pastes carry a caller-sent Digest. The container run calls a real model through the Provider "Claude Code in this container" and fails at once without `CLAUDE_CODE_OAUTH_TOKEN`. Set `GITHUB_TOKEN` to avoid GitHub's anonymous limit.

## Live deployment guard

Only the `deploy` job of the gate workflow targets `--env live`. A machine signed in to Wrangler reaches the live account, and `CI=true` skips Wrangler's confirmation prompt, so a local check uses `--local`. The one exception is the read-only `select` that lists colliding comment ids before a migration that copies a table, which the owner runs by hand ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#a-migration-that-copies-a-table)).

## Layout shift sweep

The sweep measures every screen and flow for layout shift. It runs only when the owner asks for it, for that request alone, and it is not part of the gate. The smoke's layout shift step is a different check and stays in the gate.

- **The Instance.** `node tools/layout-shift/serve.ts <info file>` builds the app and starts the seeded Instance of the README screenshots, and runs until `SIGINT` or `SIGTERM`. With `new` as its second argument it starts an Instance with no owner, which a flow can set up only once, so that flow needs a new Instance for each run and each width.
- **The measurement.** The measuring script, `shifts.mjs`, belongs to the `fix-layout-shift` agent skill, which this repository does not hold. Run it from the checkout, so that it finds Playwright: `LAYOUT_SHIFT_INFO=<info file> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts before 3`. `SHIFTS_ONLY`, a regular expression, picks screens by name.
- **Reading a flow.** The browser sets [`hadRecentInput`](https://wicg.github.io/layout-instability/#dom-layoutshift-hadrecentinput) on a shift for 500 ms after an [input from a device](https://wicg.github.io/layout-instability/#sec-input-exclusion). On Slow 4G an answer arrives later, so a flow's entries include movement the press asked for, and the window covers the whole page. Judge each entry by what moved and whether the press asked for it. Playwright's `selectOption` and `fill` send no device input, so pick an option or replace a box with the sweep's own `select` and `fill` helpers.
- **Fonts on a cold load.** In the Slow 4G sweep, fonts and Styles that are cached in the browser and match the Instance keep their geometry on a cold load. A later swap to a fallback face fails the sweep, and an explicit Look pick can still reflow the page.
- **One Instance for each label.** The sign-in flow sends a wrong password at each width of each run, which locks sign-in after 10 of them. Start a new Instance for the runs of each label, 3 runs at most.
- **A change against its base.** Measure the changed screens once on the base and once on the change: `SHIFTS_ONLY=<regular expression> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts <label> 1`, with a new label and a new Instance for each, and one `LAYOUT_SHIFT_OUT` for every run of the check. When the rows of the two summaries are the same, no added shift is known; a shift that shows in only some runs can pass this check. When a row differs, run its screens 3 more times on each commit under new labels. A row is added when it shows in at least 2 of the 3 runs on the change and in none on the base, and gone in the opposite case; the report names any other pattern as intermittent. `compare` on the two first labels must exit 0, so a screen missing on one side shows. A base run serves another change on the same commit only for the screens it measured, and only when that change edits neither the sweep's list nor the seeded Instance.

## What no check covers

- The Extension in a real browser, beyond the package command's load of the Chrome zip in Chromium, which starts its worker and opens the popup and the settings page with no Instance saved.
- Contrast in a browser. The static `impeccable detect` check runs, and the smoke spec measures some touch targets against 44px on a phone.
- Layout shift outside the smoke's layout shift step: at any width but 390px, in a populated Grid, with a Font or Style other than the default, in the Model field of Settings once a saved Provider's model list arrives, after any press but a refused Paste, and in the AI section when a press's result wraps past its one reserved line.
- Every Provider but Claude Code, which runs on the container only, so no check runs OpenRouter, any other HTTP Provider or the Codex executor.
- The answer of the Grok Bot's webhook. The settings route accepts only a public https address and the Node network refuses a private host, so a test that needs a sent task runs the real send, which fails, and marks the task accepted with `acceptedByBot`.
- The bot script's `failed` answer of `mark` and its update path, because the install fetches from raw.githubusercontent.com ([Open items and unverified claims](architecture/open-items-and-unverified-claims.md#threadsift-bot-share-target-and-bot-script) gives the local runs).
- The Reddit-with-a-thread rule, because the built-in route it falls back to requests reddit.com.
- How workerd follows a redirect or passes Cloudflare's 530 through: the test of `originFetch` runs on Node's `fetch`, not on workerd.
- The deploy tool past its refusal of a secrets file, because the rest reaches a Cloudflare account.
- A zip past 4 GiB or 65,535 entries in a real Export, a Restore of a stored image, an upload split into several parts, and a deploy that changes the table list during an Export (`list-changed`).
- The `folder-permission` answer of the Vault folder when the tests run as root, because that test skips itself.
- A broad check against a deployed copy. The deploy job only waits for the live Worker to answer 200.

## Compare Providers

The provider comparison tool runs the same Digest task on Items of the owner's library through several Providers and records each result. It chooses no default model. Run it from a checkout with `direnv exec . node tools/provider-comparison.ts`; with no arguments it prints its usage.

- The owner's library data stays outside every git checkout: the Item list, the captured inputs, `providers.json`, both CLI homes and any terminal output you keep.
- Capture reads the database with its `files` folder beside it, so copy both together.
- Reuse one `inputs.json` for every run you want to compare, even when the library has changed since. Capture again only after the Digest-contract files change.
- Put no secret in either JSON file or in a command argument. Inject `OPENROUTER_API_KEY` from the secret store.
- OpenRouter rows take only model ids that end in `:free`. The free router and the CLI defaults are unsuitable, because the executors do not report which model actually answered. Keep the key's own free-only guardrail on.
