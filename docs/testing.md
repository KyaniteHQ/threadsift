# Testing

Read this page before you write, change or delete a test. It overrides broader testing instructions.

## Policy

- The suite should catch about 80% of problems for about 20% of the effort. It covers lost or corrupted saved data, sign-in and secrets, migrations, Export and Restore, saving links, and the main things the owner does in the app. Delete a test that protects none of these.
- A bug gets a new test only when it touches saved data, sign-in, saving a link, or search and reading. A serious review finding always gets one. Extend the closest case first.
- Tests run the real code on a real database and real runtimes, with no mocks, stubs, replayed network exchanges or test-only seams. A vendor's local runtime (`cf dev` with local D1, R2 and Queues, Podman, Chromium) counts as real.
- When nothing else shows the requirement, a test may control the clock, capture warnings, pass a captured response body to a parser, hold or drop an answer on its way to the screen, or wrap a real function to force an order or count its calls.
- Run the suite under a changed system clock only with a private `/dev/shm`, because `tools/test-scratch.ts` deletes the folders of other runs that then look old.
- A test of a repair fails with that one repair undone and passes with it.
- Fix the cause of a flaky run, because a retry or a sleep hides it.

## Tests that caught real mistakes

In December 2026 these stopped a real mistake, in CI or on the owner's machine. Do not delete or narrow one without a test that fails for the same mistake.

- `bot-release.test.ts`: a release script that copied into a folder it had not made.
- `restore-limits.test.ts`, the row at the D1 boundary: a row of exactly the largest size went to the wrong path.
- `list-filters-and-counts.test.ts`: code that the server shares imported a component of the screen.
- Both browser smoke tests: a sign-in page that waited for another tab, controls that a tooltip or a disabled button kept from working, a reading place that was lost, and Export and Restore.
- The image build before the container smoke: fonts that the web build did not get.
- The packaging check of the Extension: text that was not ASCII.

An earlier edition of this list also names `bot-kinds-apply.test.ts`, for a job lost to the job loop, and `openapi.test.ts`, for routes that differed from the served document. No failure of December shows either, so the evidence is only this line. Keep both.

## State transitions

For a change to a lease, a deletion, Restore, a migration, or a state with more than one writer, test the allowed path and the one interleaving or interrupted write that could lose data. Force the order on real runtimes.

## Commands

- One file: `pnpm test test/<file>.test.ts`. All core tests: `pnpm test`. The built Worker: `pnpm run test:worker`.
- The core tests take every thread when `CI` is set, as on GitHub, and half of them otherwise, because agents run suites side by side: on 16 threads two suites at once then end sooner and need 12 GB of memory instead of 18.
- `devenv tasks run ci:gate` is the gate without the browser smoke and the built Worker tests. `devenv test` is not the gate, because it starts the dev processes.
- A test or hook ends after 120 seconds. A test stuck in a loop ends only at the time limit of the CI job. A test file in which no test passes fails the run, except under `-t`.

## Core tests

- CI runs the core tests in four parts. `tools/test-parts.ts` deals the slowest files over the parts and starts them first, because the usual split counts files and not time. When the parts of a run end more than 10 seconds apart, correct its list.
- Files share worker processes. Close every resource, restore each global and `fetch` stand-in, and keep fixtures to their own file. `linkedom` shares its element classes between documents, so also remove a property you set on `window.HTMLElement.prototype`.
- Save several Items one after another. Saved together, they wait behind each other, and the wait of the last one runs out under load.
- The run prints no console output of a passing test. For a measurement by hand, write the numbers to a file.
- Every wait on a Restore takes `RESTORE_DEADLINE_MS`, because other tests keep the machine busy.
- A test file can fail after its last test, when `plan-guard.ts` refuses the plan of a statement that ran in it ([Speed](architecture/speed.md)). The message says how to rewrite the statement.
- A test database has the limits of D1, so a query that Cloudflare would refuse fails here too.
- An Instance of `test/instance.ts` fails a request that is answered with a status its served API document does not declare, so declare a new refusal on its route. A test that injects an internal error calls `expectFault` first.
- Judge the speed of a function by how its cost grows with its input. A limit in milliseconds measures the other work of the machine, also with CPU time.
- The test DOM has no `ariaDisabled`, so read `getAttribute("aria-disabled")`. Type into a field with `typeInto` of `test/typing.ts`.
- A test that needs an open job holds it open until the test acts, because polling can miss a short job.
- Use the route when a caller can supply the input and see the result there. Call production code directly only for literal input to a parser or rule, for an adapter no route reaches, for a step that would contact an outside service, and to stage a race.
- Reach no working Provider and no internet host. `tools/checks/test-network-guard.ts` refuses each connection of a test process to another machine, also one in the same network, and then fails the test or its file. Use a `.test` or `.invalid` name, which the guard reports as not found, for a link that nobody has to answer, and `outsideServer` for one that needs an answer. The guard also refuses X's public oEmbed endpoint, but fails no test for it, because every saved X thread asks it. A child process inherits proxy variables that send `curl`, Git over HTTPS and Node to a closed port. One that gets its own `env` is free of them, and so is a program that ignores proxies. The bot release test passes its own `env`, because it asks `origin` for a tag that the clone lacks.
- The suite needs Linux, `python3`, `curl` and `flock`. It also needs a machine name other than `localhost` that resolves only to the machine itself or to private addresses. A loopback entry in `/etc/hosts` is enough.

## Double fire

`double-fire-routes`, `double-fire-jobs` and `double-fire-pairs` fire every write route, webhook path and job twice at the same millisecond, and then with one fault: a lost answer, a run that died before or after a call, a run that stalled while a second one worked, a late or repeated delivery, or the same revision, claim or task credential with another body. The stored end state must equal that of a run without the fault, or of one of the two orders when two different calls meet. The database, the files and the app are real. The services outside are stand-ins (`test/double-fire/outside.ts`).

- One seed picks the order of the calls and the place of the fault. A failure prints the command that replays it, such as `FIRE_ONLY='^paste$' FIRE_MODE='fault stall 7' pnpm test test/double-fire-routes.test.ts`. The number in a replay command counts calls, so it moves when the code before it gains or loses a call. A regression test finds its call by the label.
- `pnpm test` plays seed 1 on the container, and twelve pairs of calls. `FIRE_SEED` picks another seed. `FIRE_SEEDS=8` plays every fault at every call with 8 seeds and, in the file of the pairs, every pair. `FIRE_TARGET=cloudflare` uses workerd with local D1 and R2, at about 20 times the time. `FIRE_SHARD=0/8` plays one part of eight.
- A new write route or job kind needs a scenario, or a test fails. A scenario declares each line of the end state that may differ, and each call that is refused when it comes first, with the reason.

## Built Worker tests

`test-worker/` runs against the built Worker, the files that a deploy uploads. `answerFromOutside` answers every request the Worker sends out, and no binding is remote, so no test reaches a paid service. Keep both.

## Browser smoke

`devenv tasks run smoke:worker` and `devenv tasks run smoke:container` run the same two tests, one Instance each, because Restore takes only an empty library. The two Instances start at the same time, and Playwright waits only for the first, so the second test waits for its own. Add a step only for a path that no test under `test/` can prove, such as one that needs a real browser.

- The Worker smoke runs the last build. The devenv task builds first; before a direct `playwright test`, run `pnpm run build:local`, which differs from a deploy only in that it declares the two secrets, so the local server hands them to the Worker.
- The smoke pastes links that the library holds, which the app does not open, and one old X post. Only an answer that the post is gone fails the smoke.
- Run one local smoke at a time on a host, across all worktrees.
- For a fast local run: `devenv tasks run web:build`, because this run serves `dist/web`, then `THREADSIFT_TARGET=node pnpm exec playwright test --project=smoke`. It does not replace the other two.
- A test page that must be read needs at least `MIN_ARTICLE_WORDS` words, or the Item keeps no post text.
- The trace of a failed test holds the owner key of its Instance, which ends with the run.
- A removed worktree leaves its image behind. List them with `podman images --filter reference='localhost/threadsift:smoke-*'` and remove yours with `podman rmi <image>`.

## Screen check

`pnpm run check:screens` (devenv task `ci:screens`) builds the web app, seeds a full and an empty Instance and opens every page of the route table in Chromium, every section of Settings and every seeded Item, on a 360 px phone and on a desktop. Each must open without an error, show its landmark and not scroll sideways. It takes about 30 seconds.

- A new page needs its landmark in `SHOWS` of `tools/checks/check-screens.ts`, which tells the page from a missing one. The type check asks for it.
- For a state that only one kind of Item shows, seed the Item in `tools/sample-instance/hard-items.ts`.

## Live check

The live check reaches the internet and blocks nothing. Run it by hand before a release: the workflow `live check`, or `devenv tasks run live:worker` and `devenv tasks run live:container`. The container run calls a real model and needs `CLAUDE_CODE_OAUTH_TOKEN`. The Worker run calls none. Set `GITHUB_TOKEN` to avoid GitHub's limit for anonymous requests.

## Live deployment guard

Only the `deploy` job of the gate workflow targets the live Worker, with `--mode live`. A machine signed in to `cf` may reach a live account, of this or another project. A `cf d1` command reaches the real database unless it has `--local`, so a local check passes it. `cf d1 query` has no local mode, so use `cf d1 raw`.

## What no check covers

Prove these by hand when your change touches them:

- The Extension's toolbar click, permission prompt and Firefox.
- What a press does on the screen, focus, screen reader messages and forced colours.
- A passkey in Firefox and Safari, on a phone and on a security key. The smoke uses the virtual device of Chromium. A passkey that the browser adds by itself after a sign-in with the owner key was never seen to finish: that device leaves the question open.
- The sign-in in Safari on a Mac, and the `https` address for the same computer in the self-hosting guide there. Only WebKit on Linux was tried.
- Layout shift, and contrast.
- Alignment and crowding, text that is cut off, and the screens at tablet width. The `layout-check` skill photographs and measures the screens, and a person or an agent judges them.
- Every Provider but Claude Code.
- The answer of the Grok Bot's webhook, and the bot script's update path.
- How workerd follows a redirect. The test of `originFetch` runs on Node.
- `pnpm run deploy` past its check of the secrets file.
- An Export over 4 GiB or 65,535 entries, and one whose change pass goes on in the next slice.
- The deployed copy, beyond the 200 of `/api/session` that the deploy waits for.
