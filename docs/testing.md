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
- `pnpm test N` runs the core tests in `N` shards. When shard `i/N` fails, run it with the same `N` to reproduce its layout; `pnpm test 1` checks that all files can share one process. On 2026-11-21 on a 16-core machine, the default run took about 30 s, `taskset -c 0-3 pnpm test` took 59.8 s and `pnpm test 1` took 237 s. On 2026-11-24 on a loaded 24-core machine, the 8 Export, Restore and zip test files took 104 s run one after the other, and the longest took 27 s.
- `pnpm test` puts its scratch folder, which is the `TMPDIR` of all shards, on `/dev/shm` when that is a tmpfs, because each SQLite commit of a test Instance syncs to disk. On 2026-12-08 on a 24-core machine whose `/tmp` is on btrfs, the default run took 402 s with the folder in `/tmp` and 59 s with it on `/dev/shm`, and the folder held at most 51 MB of memory. The bookmark sync suite took 341 s and 40 s in the two runs. On 2026-12-09 at a load average of 20 to 26, the default run took 120 s and 132 s with that suite in one file and 90 s and 99 s with its twenty-page window cases in a second file, and in the two-file runs the shards holding those two files finished last. A run killed with SIGKILL leaves its folder behind, and no tmpfiles rule cleans `/dev/shm`, so a later run removes folders older than an hour.
- The runner kills a shard with SIGKILL when it has no result after one minute for each of its files, and at least 10 minutes, and reports it as `no result after N minutes` with `Missing test summary`. SIGKILL, because `node --test` handles SIGTERM in JavaScript, which a test stuck in a loop never lets run. On 2026-12-09, after a checkout's `node_modules` broke mid-run, six shards finished their tests and their processes never exited, because failed tests left Instances running, and the run waited until it was stopped.
- `devenv tasks run x-api:probe` spends X API credit; only the owner or the roadmap's orchestrator runs it, by hand ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#x-api-probe)).

## Core tests

Each file states the requirement it proves. Files in a shard share one process, so each file closes its resources, restores process globals and keeps its own mutable fixtures.

A core test reaches no host on the internet, with three exceptions:

- A test that stores an X thread through an intake answer lets the `x_verify` job ask X's public oEmbed endpoint (`publish.x.com`) for the post.
- The fetcher plug-in test looks up `www.reddit.com`.
- The release test "passes on the files of the repository" runs `tools/bot-release.sh check` on the real clone. When the clone lacks the tag that `SKILL.md` pins, the script asks `origin` with `git ls-remote`. A tag that `origin` reports absent is an unpublished release, so the check passes. A failed lookup fails the check.

Every other host is reserved (`.test`, `.invalid`), the machine's own, or a refused local port. No core test reaches a working Provider. The suite passes with only the loopback interface up (`unshare -rn`) while the clone holds the tag that `SKILL.md` pins.

**The machine's own host name.** Two tests use `ownRefusedHostName`, so the machine needs a name other than `localhost` or a name under `.localhost`, and every address it resolves to must be non-global or assigned to one of the machine's interfaces. A loopback entry for the name in `/etc/hosts` is enough.

**Host tools.** The Grok Bot script tests need `python3`, `curl` and `flock`, and the zip listing test needs `python3`. The bot release check needs Bash, Git and `sha256sum`. The task lock tests and the bot credential test read `/proc`, so the suite needs Linux.

**What a test observes, and why.** A test wraps a real function or reads a side channel only where nothing else shows the requirement:

- The unread body test reads `bytesRead` of the server's socket when the 413 is ready, because the client's `finish` event fires when the bytes reach the kernel, not when the server holds them.
- The bot credential test reads `/proc/<pid>/cmdline` of each child of the script, because only the argument list shows whether a token went to `curl` as an argument.
- The task lock tests hold the real lock from a second process and read `/proc/locks` to see that both runs wait for it.
- The X refusal race wraps the real `enqueue` to read its delay, because the Node queue wakes the loop without reading the delay, so a correct stored due time can hide a wrong delay.
- The Highlights page paging case counts the `db.batch` calls that hold the total, because a page read from a `cursor` answers the same body whether or not it counted the library again.
- The two one-paragraph cases of the fetcher plug-in test each start their own Instance, read `process.cpuUsage` from before the Paste to after the Reader response, and fail at `PARSE_CPU_BUDGET_MS` (30,000 ms). The Instance parses the page on the page reader's thread and again on the main thread, so only the figure of the whole process holds both. That figure also holds the test runner's own work and the garbage collector's threads, and closing the Instance when the case ends stops its jobs, so one case does not charge its CPU to the next. The wait for the Item to settle still runs on wall time and ends at `FETCH_DEADLINE_MS` (120 seconds, the deadline of the page read). On 2026-12-10, on a 24-thread Ryzen AI 9 HX 370 in the power-saver profile (CPU capped at 2.0 GHz) with Node 26.13.1, one Paste cost 6.1 to 7.4 CPU seconds alone and up to 12.3 beside 48 or 72 busy loops (`yes > /dev/null`), where one case took 39.9 seconds of wall time. With the `~` key of `DELIMITER_OVERFLOW` removed, the delimiter page cost 64.9 CPU seconds, and without `remarkDataRun` the short-lines page cost 160 CPU seconds and the delimiter page 139 when the 120 second deadline ended it. A host that parses 2.2 times faster than this one lets the missing `~` key pass, and one that is 2.4 times slower fails the healthy parse. Repeat: `node --test --test-isolation=none --test-name-pattern='one paragraph|short lines' test/fetcher-plugins.test.ts` prints each figure as `the Paste cost N ms of CPU`.

**The bot cleanup tests.** The script cuts by `find -mmin`, so it cannot run under the test clock. The fixtures sit 30 seconds either side of a cutoff, and with GNU find 4.11.0 the pair catches a cutoff moved one minute in either direction. The delay between aging a file and the script's own `find` must stay under 30 seconds, so a long pause on a loaded host fails the test.

**Where a test calls code directly.** Use the route when the caller can supply the input and observe the result there. Call production code directly only for one of these:

- **Literal input**: parsers, result schemas and selection rules, to check limits, ordering and refusals that a request or a live service cannot reliably supply.
- **Adapters the routes do not reach**: the Node adapters and the Worker's fetch, started on a loopback server, a temporary folder or a migrated database. The repository's own tools run as real child processes on temporary files.
- **External calls**: a step that would contact Reddit, X or a short-link service is driven through the real database instead.
- **Intermediate states and races**: stage the competing writes on a real database when a request hides their order.

## Browser smoke

- **Deadline.** Playwright gives each of the five tests 360 seconds on both install targets. A local run of `devenv tasks run smoke:worker` or `smoke:container` must finish the whole command in 270 seconds or less, setup included, to leave a quarter of one test's 360 seconds. The budget is a policy for the command, and Playwright does not enforce it. On 2026-12-06 on a loaded workstation (load average 5 to 20) the Worker task took 279 and 292 seconds and the container task 245, and the scenario alone took 345 seconds at a load average near 20, so the budget holds only on a quiet host. On 2026-12-05 on a quiet host the Worker task took 231 to 235 seconds in three runs and the container task 242. In CI that day the Worker task took 212 seconds and the container task 237.
- **Tests and order.** The smoke has five tests on one Instance. The first sets up the owner and checks the empty screens, so it runs first on a new Instance. The other four sign in with the owner key that the first test of the run stored in a private temporary folder, or set the owner up themselves when they run first. A global setup makes the key folder new for each run and removes it when the run ends. The Reader, Restore and Grid tests and the Restore step of the first test save their own Items, find them by the ids the API returns, remove every Item they saved when they end, and put back what else they change: Grid its shared Look settings (every key, with the default for a key the Instance had not stored, so the effective Look is the same), each Restore its restore row (by id). A fixture that a test inserts by SQL or by a Paste on screen is registered by its link before the step that can fail, so the cleanup finds it after a failed step. The library test's Backup step saves Items until the library holds more than 50 (the list page size) and 40 (the Export slice size), so the browser smoke follows the list's second page and the Export crosses a slice (the Backup held 56 Items when the three tests kept theirs and 37 once each removed its own, measured on 2026-12-13 on the Node launcher). They read nothing another test saved, so each passes alone, in any order and twice in a row on one Instance. The library test needs only the owner, and the empty-screen steps of the first test still need an Instance with no Items and no Log lines. The key file lives outside the Playwright output folder, which CI uploads when a run fails, but the trace of a failed test in that folder still holds the owner key that the run typed (measured on 2026-12-13); the key belongs to the Instance the run starts and stops, so it opens nothing after the run.
- **Local runs on the Node launcher.** Run `devenv tasks run web:build` first, because the launcher serves the built `dist/web`. `THREADSIFT_TARGET=node pnpm exec playwright test --project=smoke` then starts `node src/targets/node/index.ts`, the server the container runs, on a new data folder under `.wrangler/smoke/node`, with no Podman image and no Wrangler. Pick one test with `-g`. Run the independent three in a random order, twice each, with `--fully-parallel --workers=1 --repeat-each=2 --shuffle=<seed> -g 'the Reader opens|while a restore holds|Grid and List'`; the seed reproduces the order. This is a faster check of the same tests, not a third install target, and it does not replace `smoke:worker` or `smoke:container`. On 2026-12-12 on a loaded workstation (load average 5 to 11) the five tests took 240 s on the Node launcher, and the single test they replaced took 250 s.
- **Scrollbars.** The smoke's Chromium hides scrollbars, so a scroller without `scrollbar-gutter: stable` takes no room, and the pane-width steps rely on that. The step that checks the Reader's title opens its own Chromium without `--hide-scrollbars`, because the room of a scrollbar is what moves the title. That step must see the Reader's scroller overflow after the detail arrives, so it cannot pass on a scroller that never scrolls.
- **Images.** Each checkout builds and serves its own image and port, derived from its path. Two checkouts can pick the same port (about 1 in 10,000), and the second run then fails to start. The image prune of `container:build` removes only labelled images that no tag points to and no container uses, so a checkout cannot remove another checkout's image, even when two tags share an image ID. A removed worktree leaves its tagged image behind: list them with `podman images --filter reference='localhost/threadsift:smoke-*'` and remove the ones you no longer need with `podman rmi <image>`.

## Live check

The live check reaches the internet. Run it by hand before a release; it blocks neither a pull request nor the deploy. The Worker run calls no model, because its Pastes carry a caller-sent Digest. The container run calls a real model through the Provider "Claude Code in this container" and fails at once without `CLAUDE_CODE_OAUTH_TOKEN`. Set `GITHUB_TOKEN` to avoid GitHub's anonymous limit.

## Live deployment guard

Only the `deploy` job of the gate workflow targets `--env live`. A machine signed in to Wrangler reaches the live account, and `CI=true` skips Wrangler's confirmation prompt, so a local check uses `--local`. The one exception is the move of a remote database onto the baseline migration, which the owner or the orchestrator runs by hand, and only the live demo's move names `--env live` ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#moving-a-database-onto-the-baseline)).

## Layout shift sweep

The sweep measures every screen and flow for layout shift. It runs only when the owner asks for it, for that request alone, and it is not part of the gate. The smoke's layout shift step is a different check and stays in the gate.

- **The Instance.** `node tools/layout-shift/serve.ts <info file>` builds the app and starts the seeded Instance of the README screenshots, and runs until `SIGINT` or `SIGTERM`. The seeded Instance has made-up Items, a stub Provider and an address on the loopback interface only. With `new` as its second argument it starts an Instance with no owner, which a flow can set up only once, so that flow needs a new Instance for each run and each width. That run records no video, because the setup code shows in the page.
- **Width and info file.** A run on a new Instance measures the width that `LAYOUT_SHIFT_WIDTH` names: `phone`, the default, or `desktop`. `compare` needs `LAYOUT_SHIFT_INFO` to name a readable info file.
- **No spending.** No press calls Workers AI or the X API: an X link is stored without a read, and the Settings presses hold no key. One press pastes a link under the reserved `.invalid` name, so the Instance asks the machine's resolver for that name.
- **The measurement.** The measuring script, `shifts.mjs`, belongs to the `fix-layout-shift` agent skill, which this repository does not hold. Run it from the checkout, so that it finds Playwright: `LAYOUT_SHIFT_INFO=<info file> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts before 3`. `SHIFTS_ONLY`, a regular expression, picks screens by name.
- **Reading a flow.** The browser sets [`hadRecentInput`](https://wicg.github.io/layout-instability/#dom-layoutshift-hadrecentinput) on a shift for 500 ms after an [input from a device](https://wicg.github.io/layout-instability/#sec-input-exclusion). On Slow 4G an answer arrives later, so a flow's entries include movement the press asked for, and the window covers the whole page. Judge each entry by what moved and whether the press asked for it. Playwright's `selectOption` and `fill` send no device input, so pick an option or replace a box with the sweep's own `select` and `fill` helpers.
- **Fonts on a cold load.** In the Slow 4G sweep, fonts and Styles that are cached in the browser and match the Instance keep their geometry on a cold load. A later swap to a fallback face fails the sweep, and an explicit Look pick can still reflow the page.
- **A change against its base.** Measure the changed screens once on the base and once on the change: `SHIFTS_ONLY=<regular expression> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts <label> 1`, with a new label and a new Instance for each, and one `LAYOUT_SHIFT_OUT` for every run of the check. When the rows of the two summaries are the same, no added shift is known; a shift that shows in only some runs can pass this check. When a row differs, run its screens 3 more times on each commit under new labels. A row is added when it shows in at least 2 of the 3 runs on the change and in none on the base, and gone in the opposite case; the report names any other pattern as intermittent. `compare` on the two first labels must exit 0, so a screen missing on one side shows. A base run serves another change on the same commit only for the screens it measured, and only when that change edits neither the sweep's list nor the seeded Instance.

## What no check covers

- The Extension in a real browser, beyond the package command's two runs in Chromium. The first loads the Chrome zip as built, starts its worker and opens the popup and the settings page with no Instance saved. The second loads a copy of the zip, enters a loopback Node Instance and an agent token with a Daily budget of 1 on the settings page, and presses Save settings. It then makes two Saves at once of a loopback article, through a loopback forwarder that holds the first Save request until the second arrives, and checks that they make one Item that holds the captured text. Last, it checks the budget refusal on a second article. When less of the UTC day is left than the Saves may take, it first waits for the next UTC day, because the Daily budget counts per UTC day. The second run leaves out:
  - The toolbar click. `chrome.action.openPopup()` opened no popup page in headless Chromium in a run on 2026-12-13, so the check opens the popup page in a background tab.
  - The browser's permission prompt. The copy's manifest grants the two loopback hosts, and the shipped manifest stays unchanged.
  - A popup closed before the answer, and the badge the worker sets then, because whether the answer arrives first depends on timing.
  - Reddit threads and Firefox.
- Contrast in a browser. The static `impeccable detect` check runs, and the smoke spec measures some touch targets against 44px on a phone.
- Layout shift outside the smoke's layout shift step: at any width but 390px, in a populated Grid, with a Font or Style other than the default, in the Model field of Settings once a saved Provider's model list arrives, after any press but a refused Paste, and in the AI section when a press's result wraps past its one reserved line.
- Every Provider but Claude Code, which runs on the container only, so no check runs OpenRouter, any other HTTP Provider or the Codex executor.
- The answer of the Grok Bot's webhook. The settings route accepts only a public https address and the Node network refuses a private host, so a test that needs a sent task runs the real send, which fails, and marks the task accepted with `acceptedByBot`.
- The bot script's `failed` answer of `mark` and its update path, because the install fetches from raw.githubusercontent.com ([Open items and unverified claims](architecture/open-items-and-unverified-claims.md#threadsift-bot-share-target-and-bot-script) gives the local runs).
- The Reddit-with-a-thread rule, because the built-in route it falls back to requests reddit.com.
- How workerd follows a redirect or passes Cloudflare's 530 through: the test of `originFetch` runs on Node's `fetch`, not on workerd.
- The deploy tool past its refusal of a secrets file, because the rest reaches a Cloudflare account.
- A zip past 4 GiB or 65,535 entries in a real Export, and a deploy that changes the table list during an Export (`list-changed`).
- An Export that fails with `replacement-refused` for a record line above `RESTORE_LINE_BYTES` (`line`), a manifest above `RESTORE_MANIFEST_BYTES` (`manifest`), `task-owner` or `pages`. A test calls `endOfSlice` with a tally above `EXPORT_TALLY_BYTES`, but no whole Export runs to the `tally` failure. The end pass of an Export on a Worker is also unchecked: the code counts its D1 statements per slice, and the tests run it on Node only.
- The `folder-permission` answer of the Vault folder when the tests run as root, because that test skips itself.
- A Reddit archive fill. The tests check who may change the archive setting and read it back, and the smoke switches it, but no check runs a fill.
- A broad check against a deployed copy. The deploy job only waits for the live Worker to answer 200.

## Compare Providers

Run `direnv exec . node tools/provider-comparison.ts` from a checkout; with no arguments it prints its usage.

- The owner's library data stays outside every git checkout: the Item list, the captured inputs, `providers.json`, both CLI homes and any terminal output you keep.
- Capture reads the database with its `files` folder beside it, so copy both together.
- Reuse one `inputs.json` for every run you want to compare, even when the library has changed since. Capture again only after the Digest-contract files change.
- Put no secret in either JSON file or in a command argument. Inject `OPENROUTER_API_KEY` from the secret store.
- Leave `CLOUDFLARE_WORKERS_AI_TOKEN` unset, so the Workers AI row records `workers-ai-credentials-missing` and the run sends no billable call ([Spending](../AGENTS.md#spending)).
- Capture needs the Instance's `THREADSIFT_SECRET_KEY` when a linked GitHub page needs the library's saved GitHub token.
- A Grok Bot row records `bot-callback-fixed-to-live-instance`, because the bot's routine answers the live Instance. The comparison sends the bot no webhook and changes no bot settings.
- OpenRouter rows take only model ids that end in `:free`. The free router and the CLI defaults are unsuitable, because the executors do not report which model actually answered. Keep the key's own free-only guardrail on.
