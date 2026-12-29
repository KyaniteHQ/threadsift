# Testing

Read this page before you write, change or delete a test. It overrides broader testing instructions.

## Policy

- The suite should catch about 80% of problems for about 20% of the effort. It covers lost or corrupted saved data, sign-in and secrets, migrations, Export and Restore, saving links, and the main things the owner does in the app. Delete a test that protects none of these.
- Add a test without asking when it covers one of those, reproduces a bug there, or proves a serious review finding. Extend the closest case first.
- Tests run the real code on a real database and real runtimes, with no mocks, stubs, replayed network exchanges or test-only seams. A vendor's local runtime (`cf dev` with local D1, R2 and Queues, Podman, Chromium) counts as real.
- When nothing else shows the requirement, a test may control the clock, capture warnings, pass a captured response body to a parser, hold or drop an answer on its way to the screen, or wrap a real function to force an order or count its calls.
- A test of a repair fails with that one repair undone and passes with it.
- Fix the cause of a flaky run, because a retry or a sleep hides it.

## Tests that caught real mistakes

In the 30 days before 27 December 2026 these stopped a real mistake, in CI or on the owner's machine. Do not delete or narrow one without a test that fails for the same mistake.

- `proposals-merge-bot.test.ts`: a job lost to the job loop.
- `bot-release.test.ts`: released bot files that did not match their hashes.
- `openapi.test.ts`: routes that differed from the served document.
- Both browser smoke tests: Export and Restore, a session title, and a Topic page that shifted.

## State transitions

For a change to a lease, a deletion, Restore, a migration, or a state with more than one writer, test the allowed path and the one interleaving or interrupted write that could lose data. Force the order on real runtimes.

## Commands

- One file: `pnpm test test/<file>.test.ts`. All core tests: `pnpm test`. The built Worker: `pnpm run test:worker`.
- The core tests take every thread on GitHub and half of them elsewhere, because agents run suites side by side there: on 16 threads one suite alone then takes 27 s instead of 24 s with a quarter less CPU time, and two at once end sooner and need 12 GB of memory instead of 18.
- `devenv tasks run ci:gate` is the gate without the browser smoke and the built Worker tests. `devenv test` is not the gate, because it starts the dev processes.
- A test or hook ends after 120 seconds. A test stuck in a loop ends only at the time limit of the CI job. A test file in which no test passes fails the run, except under `-t`.

## Core tests

- Files share worker processes. Close every resource, restore each global and `fetch` stand-in, and keep fixtures to their own file. `linkedom` shares its element classes between documents, so also remove a property you set on `window.HTMLElement.prototype`.
- Save several Items one after another. Saved together, they wait behind each other, and the wait of the last one runs out under load.
- Every wait on a Restore takes `RESTORE_DEADLINE_MS`, because other tests keep the machine busy.
- A test file can fail after its last test, when `plan-guard.ts` refuses the plan of a statement that ran in it ([Speed](architecture/speed.md)). The message says how to rewrite the statement.
- A test database has the limits of D1, so a query that Cloudflare would refuse fails here too.
- An Instance of `test/instance.ts` fails a request that is answered with a status its served API document does not declare, so declare a new refusal on its route. A test that injects an internal error calls `expectFault` first.
- A test that needs an open job holds it open until the test acts, because polling can miss a short job.
- Use the route when a caller can supply the input and see the result there. Call production code directly only for literal input to a parser or rule, for an adapter no route reaches, for a step that would contact an outside service, and to stage a race.
- Reach no working Provider and no internet host. `tools/test-network-guard.ts` refuses each connection of a test process to another machine, also one in the same network, and then fails the test or its file. Use a `.test` or `.invalid` name, which the guard reports as not found, for a link that nobody has to answer, and `outsideServer` for one that needs an answer. The guard also refuses X's public oEmbed endpoint, but fails no test for it, because every saved X thread asks it. A child process inherits proxy variables that send `curl`, Git over HTTPS and Node to a closed port. One that gets its own `env` is free of them, and so is a program that ignores proxies. The bot release test passes its own `env`, because it asks `origin` for a tag that the clone lacks.
- The suite needs Linux, `python3`, `curl` and `flock`. It also needs a machine name other than `localhost` that resolves only to the machine itself or to private addresses. A loopback entry in `/etc/hosts` is enough.

## Built Worker tests

`test-worker/` runs against the built Worker, the files that a deploy uploads. `answerFromOutside` answers every request the Worker sends out, and no binding is remote, so no test reaches a paid service. Keep both.

## Browser smoke

`devenv tasks run smoke:worker` and `devenv tasks run smoke:container` run the same two tests, one Instance each, because Restore takes only an empty library. The two Instances start at the same time, and Playwright waits only for the first, so the second test waits for its own. Add a step only for a path that no test under `test/` can prove, such as one that needs a real browser.

- The Worker smoke runs the last build. The devenv task builds first; before a direct `playwright test`, run `pnpm run build:local`, which differs from a deploy only in that it declares the two secrets, so the local server hands them to the Worker.
- Run one local smoke at a time on a host, across all worktrees.
- For a fast local run: `devenv tasks run web:build`, then `THREADSIFT_TARGET=node pnpm exec playwright test --project=smoke`. It does not replace the other two.
- A test page that must be read needs at least `MIN_ARTICLE_WORDS` words, or the Item keeps no post text.
- The trace of a failed test holds the owner key of its Instance, which ends with the run.
- A removed worktree leaves its image behind. List them with `podman images --filter reference='localhost/threadsift:smoke-*'` and remove yours with `podman rmi <image>`.

## Screen walk

`pnpm run check:screens` (devenv task `ci:screens`) builds the web app, seeds three Instances and opens every page of the route table in Chromium, on a 360 px phone and on a desktop, in each Style and Theme and in forced colours. It holds back the API answers, in two orders, to see what moves when they arrive. Then it presses and types into every control, also those that a press reveals, refuses every write except a new token or owner key, and looks at each part that a press opens in each Style and Theme. It prints one line for each problem and must print none. `phone` or `desktop` as an argument walks one width and `2/3` the second third of the screens. The gate runs the thirds of both widths side by side.

- On the states it visits it also makes what no fixture holds: on the phone the smallest Text size, where a field under 16px makes the phone zoom; text at 200%, where no text may leave the box that holds it, unless that box hides what leaves it or scrolls to it, or an ellipsis or a line clamp cuts a control's label, and where no text or control may reach past the page's edge; and a window that is 320px wide for one moment, after which every control comes back to its place. A list that scrolls by under 12px is a fault too. The large text is made in the default Style and in one more, which changes from screen to screen, so a fault that one Style draws on one screen can be missed.
- A new page or Setting is walked because the plan comes from the route table. A state that no press on those pages reaches is not walked: seed it in `tools/sample-instance/hard-items.ts`.
- The walk fails when an API answer moves something on load and when a press moves its neighbours. It does not judge what moves when a font arrives, when a field takes a choice or when a form is refused, so look at those yourself.
- One part of the phone walk also walks the pages of `PLANTED`, each with one fault, and fails when the walk misses it. A new kind of problem needs a page there.
- `COSTS` in the plan names the screens that take the walk longest, so that the thirds take the same time. When one job of the gate runs well past the others, measure them again.
- A new page needs its landmarks in `SHOWS`, which tell the page from a missing one.
- The walk takes view transitions out of the page, because they stop all frames of headless Chromium when its frame rate is not limited. It also makes the page's timers from 500 ms up 20 times longer, so that a slow machine does not end a wait of the app. What the app shows only after such a wait is not walked.
- A line in the output names a kind of control once and up to three screens where it was seen.

## Action walk

`pnpm run check:actions` (devenv task `ci:actions`) builds the web app, seeds one Instance with the hard Items and an Item in Hebrew, and asks of each screen on a desktop whether the owner can act on what it shows. `1/3`, `2/3` or `3/3` after the command runs one part; the gate runs the three side by side. `1/3` and `2/3` each take one half of the kinds of control on all screens, press them and what a press reveals, up to the fourth press in a row, with the writes answered in the browser: a press must change something the owner can see or say why not, send once, answer a refused write, keep what was typed into an empty field or over a saved value and name a Restore apart from a failure; and a blocked control sends nothing. Each way of signing out then leaves in the browser's storage no text the walk typed into a field and no line it read on a screen. `3/3` reads, types, sends each required field empty and blank, and holds back each read. The window title names the page's heading and the heading of what is opened on it. A refused empty field says so in the app's own words, not in the browser's bubble. A password field that asks the browser for the saved or a new password is not sent blank, because spaces can be part of it. A line names the rule, the screen and the control.

- A screen, a control and a route come from the app: the walk plan, the drawn page and the API document. A rule that finds nothing to judge fails, and so does a screen that never shows its landmarks.
- A new rule needs a fault in `act-planted.ts` that names its control, and a sound control beside it when the rule could mistake one. Part `2/3` walks the planted presses and part `3/3` the planted pages; a missed fault or a reported sound control fails.
- Kinds of control are pressed once, so one fault that only a second Item or screen shows can pass; the reader's controls count as one kind for every Item, and every help button as one. The first screen's controls are all in `1/3`, and only it must find a control that signs out. A control that appears only after typing, such as the Note's Save, is not pressed. Every write is refused, so a field that a write which succeeds wrongly clears is not seen. A row's title is left out of its controls' names, and the radio buttons of one section count as one control.
- Four things are allowed by name: a Reading progress save that no press asked for; a repeated `PATCH`, which sets a value; a refused Look save, which the browser keeps and sends again; and a page other than the Library that stays blank until the Look answers. The last two fail the walk when no page does them any more.

## Live check

The live check reaches the internet and blocks nothing. Run it by hand before a release: the workflow `live check`, or `devenv tasks run live:worker` and `devenv tasks run live:container`. The container run calls a real model and needs `CLAUDE_CODE_OAUTH_TOKEN`. The Worker run calls none. Set `GITHUB_TOKEN` to avoid GitHub's limit for anonymous requests.

## Live deployment guard

Only the `deploy` job of the gate workflow targets the live Worker, with `--mode live`. A machine signed in to `cf` may reach a live account, of this or another project. A `cf d1` command reaches the real database unless it has `--local`, so a local check passes it. `cf d1 query` has no local mode, so use `cf d1 raw`.

## Layout shift sweep

The screen walk finds shifts on load, on a press and while typing. This sweep measures whole flows, such as a return to the Library. Run it only when the owner asks, for that request alone.

1. `node tools/layout-shift/serve.ts <info file>` starts a seeded Instance and runs until you stop it. With `new` as a second argument it starts one with no owner, and the setup flow needs a new one for each run and width.
2. `LAYOUT_SHIFT_INFO=<info file> node <skill folder>/scripts/shifts.mjs run tools/layout-shift/screens.ts <label> 3` measures it, from the checkout. The script belongs to the `fix-layout-shift` skill. `SHIFTS_ONLY`, a regular expression, picks screens, and `LAYOUT_SHIFT_WIDTH` is `phone` or `desktop` for a new Instance.
3. To judge a change, measure base and change under two labels, each on its own Instance with one `LAYOUT_SHIFT_OUT`, then run `compare tools/layout-shift/screens.ts <before> <after>`. Repeat a screen that differs 3 times on each side. A shift is new when at least 2 of 3 runs on the change show it and none on the base do.

A flow also records movement that the press asked for, because on a slow network the answer comes after the browser's 500 ms allowance. So judge each entry by what moved.

## What no check covers

Prove these by hand when your change touches them:

- The Extension's toolbar click, permission prompt, Reddit threads and Firefox.
- Layout shift between pages, and contrast over a picture or a gradient.
- Alignment and crowding, and the screens at tablet width. The `layout-check` skill photographs and measures the screens, and a person or an agent judges them.
- Every Provider but Claude Code, and every AI executor on the Worker.
- The answer of the Grok Bot's webhook, and the bot script's update path.
- How workerd follows a redirect. The test of `originFetch` runs on Node.
- `pnpm run deploy` past its check of the secrets file.
- An Export over 4 GiB or 65,535 entries, and one whose change pass goes on in the next slice.
- A run of the Reddit archive fill.
- The deployed copy, beyond the 200 of `/api/session` that the deploy waits for.
