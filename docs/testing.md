# Testing

Read this page before you write, change or delete a test. It overrides broader testing instructions.

## Policy

- The suite should catch about 80% of problems for about 20% of the effort. It covers lost or corrupted saved data, sign-in and secrets, migrations, Export and Restore, saving links, and the main things the owner does in the app. Delete a test that protects none of these.
- Add a test without asking when it covers one of those, reproduces a bug there, or proves a serious review finding. Extend the closest case first.
- Tests run the real code on a real database and real runtimes, with no mocks, stubs, replayed network exchanges or test-only seams. A vendor's local runtime (`wrangler dev` with local D1, R2 and Queues, Podman, Chromium) counts as real. A test may capture warnings, control the clock, pass a captured response body to a parser, or wrap a real function to read its arguments or count its calls.
- A test of a repair fails with that repair undone and passes with it.
- Fix the cause of a flaky run in the test, because a retry or a sleep hides it.
- A pull request's checks take 3 minutes at the median. Over 4 minutes, making them faster is the next task.

## State transitions

For a change to a lease, a deletion, Restore, a migration, or a state with more than one writer, test the allowed path and the one interleaving or interrupted write that could lose data. Force the order on real runtimes.

## Commands

- `devenv tasks run ci:gate` is the gate without the browser smoke. `devenv test` is not the gate, because it starts the dev `processes`.
- `pnpm test N` runs the core tests in `N` shards. It splits the files by the weights that `THREADSIFT_WEIGH_TESTS=1 pnpm test 4` writes to `tools/test-weights.json`. When shard `i/N` fails, run it with the same `N`, the same test files and the same weights to reproduce its layout. A weigh run that passes changes the weights without a commit. To weigh from a GitHub run instead, download its timings with `gh run download <run id> -n core-tests -D <folder>` and run `node tools/test-weights.ts <folder>`. `pnpm test 1` checks that all files can share one process.
- A weight is the sum of the durations that the runner reports for a file's top-level tests and suites. It leaves out the time to load the file and the top-level work outside them, so a file with a slow import or a slow top-level step weighs too little. Write the table again when one shard takes much longer than the others. No check finds a stale table: a new slow file weighs 1 s until someone writes the table again.
- The runner finds the files that `node --test` finds by default in the `test/` folder, so a failing file such as `test-prefix.mjs` still fails the run. It stops on a `--test-global-setup` in `NODE_OPTIONS`, because `run()` skips that setup without an error.
- Each shard gets its files through `run({ files })`, because `node --test` reads a file argument as a glob pattern. On 2026-12-14 with Node 26.15.0 it dropped files such as `[bracket].test.mjs` and `{a,b}.test.mjs` from a run that passed, and it still dropped the second with each special character in a character class.
- The split is by time because Node's `--test-shard` gives each shard the same number of files, give or take one, so the shard with the slowest files runs on alone after the others. On 2026-12-14, on a Ryzen 7 7800X3D with Node 26.15.0, `taskset -c 0,1,8,9 pnpm test 4` (2 cores with their SMT threads) took 199 and 210 s with the split by number, and its shards took 199 to 209, 105 to 112, 73 to 89 and 52 to 60 s. With the split by time it took 172 and 173 s, and its shards took 160 to 162, 127 to 128, 172 to 173 and 135 to 136 s. The four shards share two cores for longer, so the sum of the file times was about 590 s, against 424 to 457 s with the split by number. With no `taskset` (16 shards), one run by number took 96 s and one run by time 74 s. `pnpm test 1` took 311 s.
- Every wait on a Restore's status takes `RESTORE_DEADLINE_MS`, because all shards are still busy when Restores run: on 2026-12-14 the 20 s of `SETTLE_DEADLINE_MS` ran out on the hosted runner in two runs split by time, for one Restore still in its check and one with a stored file missing. The case that leaves out a row with a repeated key took 58 s locally with the longer wait, against 21 to 22 s in the runs split by number, where its shard runs alone by then. Measure a change to the split on SMT threads: the one run split by time on 4 full cores (`taskset -c 0-3`) passed with the 20 s wait.
- A fixture that saves many Items saves them one after another, unless the test needs the overlap, because each Item's wait for `settledItem` starts at its own save and the job loop starts at most 4 jobs at a time. Items saved together spend that wait behind each other.
- A test that needs a job to stay open keeps it from ending until the test acts, because a poll that first reads after the job ended never sees it open.
- `pnpm test` puts its scratch folder, which is the `TMPDIR` of all shards, on `/dev/shm` when that is a tmpfs, because each SQLite commit of a test Instance syncs to disk. On 2026-12-08 on a 24-core machine whose `/tmp` is on btrfs, the default run took 402 s with the folder in `/tmp` and 59 s with it on `/dev/shm`, and the folder held at most 51 MB of memory. The bookmark sync suite took 341 s and 40 s in the two runs. On 2026-12-09 at a load average of 20 to 26, the default run took 120 s and 132 s with that suite in one file and 90 s and 99 s with its twenty-page window cases in a second file, and in the two-file runs the shards holding those two files finished last. A run killed with SIGKILL leaves its folder behind, and no tmpfiles rule cleans `/dev/shm`, so a later run removes folders older than an hour.
- `pnpm test` prints the failures, one line of counts for each shard and one line of totals.
- Each test file needs a test that passed, or the run fails with the file's name, because Node reports a file without tests as one passing test and counts a skipped test. A top-level test counts for the file that calls `it`, so a helper that calls it at the top level does not count for the test file.
- Each test has a limit of 120 s through the `timeout` option of `run()`, so a test that never ends fails by name. A test that leaves a server or a timer open keeps its process alive after that, so a shard ends itself 125 s after its last test and reports no summary. A test stuck in a loop blocks both timers, and only the limit for the whole process stops it.
- The runner kills a shard with SIGKILL when its process has not closed after one minute for each file of an even split by number, and at least 10 minutes, and reports it as `no result after N minutes`. The runner uses SIGKILL, because a SIGTERM handler in JavaScript never runs while a test is stuck in a loop, and a shard runs code that can add one. A shard that a signal stops does not list the tests that were running, because `run()` outside `node --test` installs no signal handler. On 2026-12-09, after a checkout's `node_modules` broke mid-run, six shards finished their tests and their processes never exited, because failed tests left Instances running, and the run waited until it was stopped.
- `devenv tasks run x-api:probe` spends X API credit; only the owner or the roadmap's orchestrator runs it, by hand ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#x-api-probe)).

## Core tests

Each file states the requirement it proves. Files in a shard share one process, so each file closes its resources, restores process globals and keeps its own mutable fixtures. `linkedom` shares its element classes between documents, so a property that a test defines on `window.HTMLElement.prototype` stays for the later files of the shard. Remove it in `t.after`.

A core test reaches no host on the internet, with two exceptions:

- A test that stores an X thread through an intake answer lets the `x_verify` job ask X's public oEmbed endpoint (`publish.x.com`) for the post.
- The release test "passes on the files of the repository" runs `tools/bot-release.sh check` on the real clone. When the clone lacks the tag that `SKILL.md` pins, the script asks `origin` with `git ls-remote`. A tag that `origin` reports absent is an unpublished release, so the check passes. A failed lookup fails the check.

Every other host is reserved (`.test`, `.invalid`), the machine's own, or a refused local port. No core test reaches a working Provider. The suite passes with only the loopback interface up (`unshare -rn`) while the clone holds the tag that `SKILL.md` pins.

**The machine's own host name.** Two tests use `ownRefusedHostName`, so the machine needs a name other than `localhost` or a name under `.localhost`, and every address it resolves to must be non-global or assigned to one of the machine's interfaces. A loopback entry for the name in `/etc/hosts` is enough.

**Host tools.** The Grok Bot script tests need `python3`, `curl` and `flock`, and the zip listing test needs `python3`. The bot release check needs Bash, Git and `sha256sum`. The bot credential case and `Instance.headThenGet` read `/proc`, so the suite needs Linux.

**What a test observes, and why.** A test wraps a real function or reads a side channel only where nothing else shows the requirement:

- The Restore recovery test (`test/restore-object-recovery.test.ts`) lets the real file write store an object and then throws, because the API alone cannot lose that acknowledgement.
- The bot credential case (`test/bot-script-events.test.ts`) reads `/proc/<pid>/cmdline` of each child of the script, because only the argument list shows whether a token went to `curl` as an argument.
- The task lock case (`test/bot-script-links.test.ts`) holds a task's lock from a second `flock` process. It shortens `TASK_LOCK_WAIT` in its copy of the script to 1 s, because the released script waits 20 s.
- `Instance.headThenGet` sends a `HEAD` and then a `GET` of a stored file and reads the links in `/proc/self/fd`, because before the garbage collector ends the process only the open descriptors show a file that an answer left open.
- The Export case under "a change made while an Export runs is in its zip, and a Restore brings it back" wraps the real `put` of the file store and makes its change when the Export writes an object of a slice (`exportChanging`), because only a write that lands between two slices shows that the zip holds a change its ordinary pass had already read past.
- The activation test (`test/owner-key-lost-answer.test.ts`, with `test/activation-fixture.ts`) draws the real session hook and the real activation hook against a real Instance, and replaces `fetch` and `addEventListener`. It forwards each request to the Instance with a cookie jar that the test holds, and it drops the answer of one activation after the Instance has stored it, because only then does the browser keep a session that the activation ended.
- The token and menu tests (`test/token-controls.test.ts`, `test/sign-out-menu.test.ts`, `test/sign-out-all.test.ts`) draw the real hooks and components into `linkedom`, with the Instance's real answers or `fetch` answers that the test holds or drops. `linkedom` has no `input` event, so `test/typing.ts` types the way React's older fallback hears it: `focusin`, then a `keyup` after the value changes, with `attachEvent`, `detachEvent` and `matches` stubbed on the input, because `linkedom` knows neither IE's event methods nor the `:user-invalid` selector. A case that needs a `.tsx` component loads a small `.ts` fixture of the context providers (`test/settings-frame.ts`, `test/screens-tokens.ts`, `test/screens-owner.ts`) with `runnerImport` (`test/component.ts`), because the contexts must come from the same module graph as the components. `component` also defines `Element` on the global object for Base UI. A test installs one `fetch` stand-in, and `answering` in `test/hook-page.ts` refuses a second one and returns a setter that changes its answer, because a stand-in that stays installed leaks into the later files of a test shard.
- The Note tests replace `localStorage`, `sessionStorage` and the Instance's answer with stand-ins, because only then can a test refuse one store, refuse a removal or hold an answer. The sign-out count test (`test/unsaved-notes.test.ts`) uses the real Web Locks of Node with the same storage stand-ins.
- The page Paste test (`test/page-paste.test.ts`) draws the real route, library store and Paste of a page into the same document and holds the answers of the Instance, because the owner can leave the page before one, and a delete can be on its way when the Paste is answered. The history of the window is a stand-in that only counts, because `linkedom` has none.
- The Topic page case (`test/topic-pages.test.ts`) draws the real hook with `fetch` answers written in the test, because a real Instance has a second page only past 50 Items.
- Four tests run the web app's own modules against a real Instance and replace only what a test must hold: what the page does with each answer to a delete (`test/delete-answers.test.ts`), a scroll to the end of the Reader (`test/reading-end.test.ts`), a Note save that the Instance stores late (`test/note-late-save.test.ts`), and a resumed Restore upload, whose Restore row the test writes with a small part size (`test/restore-upload.test.ts`). `linkedom` has no layout and no timers of its own, so the scroll test sets the sizes of the Reader and ends each pause itself.
- The guarded delete test compares every row of every table before and after a refused delete (`everyRow`), because the answer alone cannot show a Vault note or a job that was queued. It wraps the queue to show that no job was started.
- The Restore withdrawal case (`test/x-withdraw-restore.test.ts`) wraps the real database `batch` to replace the library just before a withdrawal writes, because a matching Item id must not let an old check change the new library.
- The passage withdrawal case wraps the real database `batch` to place a Paste and a Highlight after the check reads the old thread. A replacement before that read cannot expose the stale decision.

**Where a test calls code directly.** Use the route when the caller can supply the input and observe the result there. Call production code directly only for one of these:

- **Literal input**: parsers, result schemas and selection rules, to check limits, ordering and refusals that a request or a live service cannot reliably supply.
- **Adapters the routes do not reach**: the Node adapters and the Worker's fetch, started on a loopback server, a temporary folder or a migrated database. The repository's own tools run as real child processes on temporary files.
- **External calls**: a step that would contact Reddit, X or a short-link service is driven through the real database instead. A test of a whole Daily check points the X API address of its Instance at a loopback server (`xAnswering`).
- **Intermediate states and races**: stage the competing writes on a real database when a request hides their order.

The Restore test on local D1 and R2 (`test/restore-worker.test.ts`) runs the Worker storage adapters with the Node job runner and restores one file-backed Item. It loads the schema from a migrated SQLite database and uses the container limits. The Worker smoke restores inline text through the Worker request and queue paths. It does not publish an Item file through the Worker queue.

## Built Worker tests

`pnpm run test:worker` builds `dist/worker-modules` and then runs `test-worker/` against it in Cloudflare's local runtime, so no test loads a missing or half-written build. The tests load the built Worker because loading the source picks another HTML converter and fails. `answerFromOutside` answers every request the Worker sends out, and the runtime has no AI binding and no remote binding, so no test reaches a paid service. The `core` job of the `check` workflow runs it after the builds, which write `dist` too; `ci:gate` does not run it.

## Browser smoke

`smoke/smoke.spec.ts` holds two tests, run on both install targets: "first run and daily use" and "export, delete and restore". Add a step to one of them only for a path that no test under `test/` can prove, such as one that needs a real browser. The two run side by side.

- **Two Instances.** Playwright starts one server for each test, the second on the port after the smoke port, and each test sets up its own owner. One Instance cannot serve both: Restore takes only an empty library, and the Topics, Tags, Log entries and import records of the first test stay after its Items are deleted.
- **Short pages.** A Paste that carries a page of fewer than `MIN_ARTICLE_WORDS` words keeps no post text, so a test page that must be read is longer (`ARTICLE_LENGTH_FILLER`).
- **Time.** Playwright gives each test 180 seconds. A run takes under a minute, the build and the server start included (measured on 2026-12-24 on a busy 16-thread host).
- **One at a time.** Run one local smoke at a time on a host, across all worktrees. Each checkout derives its ports from its path.
- **Traces.** The trace of a failed test, which CI uploads, holds the owner key that the run typed. The key belongs to an Instance the run starts and stops, so it opens nothing after the run.
- **Node launcher.** After `devenv tasks run web:build`, `THREADSIFT_TARGET=node pnpm exec playwright test --project=smoke` runs the same tests with no Podman image and no Wrangler. It does not replace `smoke:worker` or `smoke:container`.
- **Images.** Each checkout builds and serves its own image and port, derived from its path. Two checkouts can pick the same or neighbouring ports (about 3 in 10,000), and the second run then fails to start. The image prune of `container:build` removes only labelled images that no tag points to and no container uses, so a checkout cannot remove another checkout's image, even when two tags share an image ID. A removed worktree leaves its tagged image behind: list them with `podman images --filter reference='localhost/threadsift:smoke-*'` and remove the ones you no longer need with `podman rmi <image>`.

## Live check

The live check reaches the internet. Run it by hand before a release; it blocks neither a pull request nor the deploy. The Worker run calls no model, because its Pastes carry a caller-sent Digest. The container run calls a real model through the Provider "Claude Code in this container" and fails at once without `CLAUDE_CODE_OAUTH_TOKEN`. Set `GITHUB_TOKEN` to avoid GitHub's anonymous limit.

## Live deployment guard

Only the `deploy` job of the gate workflow targets `--env live`. A machine signed in to Wrangler reaches the live account, and `CI=true` skips Wrangler's confirmation prompt, so a local check uses `--local`. The one exception is the move of a remote database onto the baseline migration, which the owner or the orchestrator runs by hand, and only the live demo's move names `--env live` ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#moving-a-database-onto-the-baseline)).

## Layout shift sweep

The sweep measures every screen and flow for layout shift. It runs only when the owner asks for it, for that request alone, and it is not part of the gate.

- **The Instance.** `node tools/layout-shift/serve.ts <info file>` builds the app and starts the seeded Instance of the README screenshots, and runs until `SIGINT` or `SIGTERM`. The seeded Instance has made-up Items, a stub Provider and an address on the loopback interface only. The seeded Items are up to 75 days old and one of them is started, so all three parts of the Shelf are full and measured. With `new` as its second argument it starts an Instance with no owner, which a flow can set up only once, so that flow needs a new Instance for each run and each width. That run records no video, because the setup code shows in the page.
- **Width and info file.** A run on a new Instance measures the width that `LAYOUT_SHIFT_WIDTH` names: `phone`, the default, or `desktop`. `compare` needs `LAYOUT_SHIFT_INFO` to name a readable info file.
- **No spending.** No press calls Workers AI or the X API: an X link is stored without a read, and the Settings presses hold no key. One press pastes a link under the reserved `.invalid` name, so the Instance asks the machine's resolver for that name.
- **The measurement.** The measuring script, `shifts.mjs`, belongs to the `fix-layout-shift` agent skill, which this repository does not hold. Run it from the checkout, so that it finds Playwright: `LAYOUT_SHIFT_INFO=<info file> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts before 3`. `SHIFTS_ONLY`, a regular expression, picks screens by name.
- **Reading a flow.** The browser sets [`hadRecentInput`](https://wicg.github.io/layout-instability/#dom-layoutshift-hadrecentinput) on a shift for 500 ms after an [input from a device](https://wicg.github.io/layout-instability/#sec-input-exclusion). On Slow 4G an answer arrives later, so a flow's entries include movement the press asked for, and the window covers the whole page. Judge each entry by what moved and whether the press asked for it. Playwright's `selectOption` and `fill` send no device input, so pick an option or replace a box with the sweep's own `select` and `fill` helpers.
- **Fonts on a cold load.** In the Slow 4G sweep, fonts and Styles that are cached in the browser and match the Instance keep their geometry on a cold load. A later swap to a fallback face fails the sweep, and an explicit Look pick can still reflow the page.
- **A change against its base.** Measure the changed screens once on the base and once on the change: `SHIFTS_ONLY=<regular expression> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts <label> 1`, with a new label and a new Instance for each, and one `LAYOUT_SHIFT_OUT` for every run of the check. When the rows of the two summaries are the same, no added shift is known; a shift that shows in only some runs can pass this check. When a row differs, run its screens 3 more times on each commit under new labels. A row is added when it shows in at least 2 of the 3 runs on the change and in none on the base, and gone in the opposite case; the report names any other pattern as intermittent. `compare` on the two first labels must exit 0, so a screen missing on one side shows. A base run serves another change on the same commit only for the screens it measured, and only when that change edits neither the sweep's list nor the seeded Instance.

## What no check covers

- No automated browser test opens Settings with a Restore that an older version started, cancels it and checks that the file picker returns.

- The Extension in a real browser, beyond the package command's two runs in Chromium. The second run saves from a copy of the zip through a loopback Node Instance. It leaves out:
  - The toolbar click. `chrome.action.openPopup()` opened no popup page in headless Chromium in a run on 2026-12-13, so the check opens the popup page in a background tab.
  - The browser's permission prompt. The copy's manifest grants the two loopback hosts, and the shipped manifest stays unchanged.
  - A popup closed before the answer, and the badge the worker sets then, because whether the answer arrives first depends on timing.
  - Reddit threads and Firefox.
- Contrast in a browser and the size of touch targets. `pnpm run check:styles` measures the token pairs of every Style.
- Layout shift. Only a [sweep](#layout-shift-sweep) that the owner asks for measures it.
- Every Provider but Claude Code, which runs on the container only, so no check runs OpenRouter, any other HTTP Provider or the Codex executor.
- The answer of the Grok Bot's webhook. The settings route accepts only a public https address and the Node network refuses a private host, so a test that needs a sent task runs the real send, which fails, and marks the task accepted with `acceptedByBot`, which also puts back the text that the failed send emptied.
- The bot script's `failed` answer of `mark` and its update path, because the install fetches from raw.githubusercontent.com.
- The Reddit-with-a-thread rule, because the built-in route it falls back to requests reddit.com.
- How workerd follows a redirect or passes Cloudflare's 530 through: the test of `originFetch` runs on Node's `fetch`, not on workerd.
- The deploy tool past its refusal of a secrets file, because the rest reaches a Cloudflare account.
- A zip past 4 GiB or 65,535 entries in a real Export, and a deploy that changes the table list during an Export (`list-changed`).
- A change pass of an Export that stops partway and goes on in the next slice, a record that two change passes of a real Export both hold (`test/restore-changes.test.ts` builds its passes by hand), and a Restore that takes the Reddit archive setting from a change pass.
- The Vault folder's `folder-permission` answer.
- A Reddit archive fill. The tests check who may change the archive setting and read it back, but no check runs a fill.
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
