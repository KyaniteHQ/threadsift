# Changing code

These rules apply to every agent that writes or changes code, config, scripts, docs, commit messages or PR bodies here. The `implementer` agent runs them, and a session that edits code directly follows them too.

## Sources

Before you use an API, a config key, a CLI flag or a library function, read its official docs, its source at the installed version under `node_modules`, or its versioned schema. A CLI's own `--help` counts. When the docs and the installed source disagree, the installed source wins. The commit message cites each source the change relies on: the URL, and for a repository the commit SHA or tag.

For X's API and developer terms, `x-docs` is X's docs MCP server, and it needs no key. Its `submit_feedback` tool is off, because it sends a report to X's docs team. The X MCP is not configured, because it calls the X API and spends X API credit.

## No comments

A fact the code cannot show goes into the commit message or the doc that owns its topic. Three kinds of comment stay:

- A tool directive that a tool reads, holding the directive alone: a lint suppression that names its rule and gives its reason after `--`, `@ts-expect-error` with its reason, `/// <reference ... />`, `// oxfmt-ignore`, and bundler annotations such as `/* @vite-ignore */`.
- A licence header that holds an `SPDX-License-Identifier:` line.
- One line that names a constraint an outside dependency, platform or protocol forces and ends with its upstream `https://` link.

The `threadsift/no-comments` lint rule holds the exact patterns for JavaScript and TypeScript. `pnpm run check:comments` holds them for CSS, HTML, shell, the Containerfile, YAML, Nix, TOML and SQL, where it also keeps a `shellcheck` directive, a Containerfile parser directive, the version after a pinned action's commit, and Drizzle's `--> statement-breakpoint`. One more block stays in CSS: the header of `design/system/tokens.css`, which defines the custom properties that scripts set and the stylesheet reads. A change that adds such a property adds one short clause to it.

## Design

The app is one core with ports, and each install target supplies an adapter per port ([One codebase, two install targets](../architecture/one-codebase-two-install-targets.md)).

- A port exists only when two production adapters need it, such as the Node and Worker targets or two Providers. A test adapter does not count, because [Testing](../testing.md) requires the production adapters. `Crypto`, `fetchers` and `vaultFolder` are the three accepted exceptions, and One codebase, two install targets gives the reason for each.
- Declare an enum list, a code or a limit once, in the contract module of the feature that owns its meaning, or in the table module of the one table that reads it when no screen, route or Extension reads the list. Tables, schemas, CHECKs, cursors and route text derive from it. `caseOf` builds a CHECK from a record, and `byteSize` writes a size.

## State, writes and failures

Before edits, apply [State machines](state-machines.md#before-editing), including the design approval rule.

- **One module owns the writes of a state.** Every other module calls it, because a second writer skips what the owner does with the row: a job closed outside `closeJob` leaves its Grok Bot task running. A job row closes only through the job close module, and a Proposal changes only through the proposal lifecycle module.
- **A write that follows an answer names what the answer was about.** Put the session, claim or revision in the same statement as the write, so a late answer about an old one changes nothing: a late reply about an old Reddit session would otherwise expire the new session. See `ofSession` and `atRevision`.
- **States that exclude each other are one value.** Use a discriminated union, because two fields can disagree and the screen then shows both. Bad: `pending: boolean` beside `sent: Note | null`. Good: `NoteAttempt`.
- **A cleanup in a `catch` or a `finally` never replaces the error.** Run it through `bestEffort`, `readOrAssume` or `withCleanup`, as `recordingFailure` shows. [Lint and format](../architecture/lint-and-format.md) says what `threadsift/no-await-before-rethrow` misses.
- **Every call that waits for something outside names its deadline.** Derive it from the constant of the side that sets the wait, because a deadline shorter than the longest legitimate wait fails a request that would have landed. When it runs out, the screen reads the state from the Instance again.
- **A write the screen may repeat accepts the answer of its own first try.** The screen cannot know that a timed-out first call did not land: a delete accepts 404 and a create reads the list again. A Note save instead shows the revision conflict panel after a lost answer. See `revokeToken` and `noteReducer`.
- **The database refuses a column that means something in one state only.** A CHECK refuses the column in every other state, as `x_checks_failed` does. Columns that only a running piece of work needs go in a table of their own, as `merge_runs` holds the place of a merge that is being applied.
- **A migration keeps every row the previous build accepted.** Judge a row by the previous build's own validator (`git show <base>:<schema file>`), not by the new schema, and seed that validator's edge values in the migration's proof: an empty and a maximum-length text, a text that starts with NUL, a lone surrogate and Unicode whitespace. SQL can measure such a text differently from Zod, as it does a text that starts with NUL ([Database and search](../architecture/database-and-search.md#migrations)), so a filter copied from the new limits can delete rows the owner already has.
- **Outside data is parsed with Zod where it enters.**

## Interface text

Every text a user reads in the product follows the Interface voice section of [the product brief](../../PRODUCT.md): labels, buttons, messages, empty states, errors, onboarding and site prose. Change the voice there. Whoever adds or edits such a text writes it by that voice, and the review checks each new or changed text against it.

The `error` text of the HTTP API is read by agents and `curl`, never shown by the web app, so it is code and stays as written.

A text that tells the owner where to look names only what a run shows there. Bad: a note that says the log has the reason while the line holds only an error class and a code. Good: a note that names the line and what it holds, written after a run of the failure and a read of the log.

## Docs, commit messages and PR bodies

Write them by the `technical-writing` skill, and apply the `humanizer` skill as that skill says. Where the skill differs from this page, this page wins.

- **A doc holds only what an agent with the code, the tests, the config and `git log` could not learn:** the reason for a choice, a measured fact with its date and command, a vendor behaviour a run showed, an owner policy, a hazard, or a gap no check covers. Point at the code; never describe or copy it.
- **Name the symbol or the command, not the file path.** A path breaks when a file moves. Keep a path only inside a command, a config key, a route or a URL.
- **Link to another doc with a Markdown link and plain link text**, such as `[Testing](../testing.md)`.
- **State the present.** A doc holds no history; a date stays only on the measurement or check that supports a current statement.
- **Update every doc line a change makes untrue, in the same change.**

## Screens and browser code

- Load the `impeccable` skill for any change to what a screen shows or how it behaves.
- The owner's rules outrank what `impeccable context` prints. Its `AUTONOMY_DIRECTIVE_CHECK` directive does not permit a question while the owner is away, and its `SUBAGENT_AUTHORIZATION` directive does not permit a subagent that the session's own rules would not start.
- The `impeccable` skill's `live` mode never edits saved content. When an element it removes or changes comes from a data item, it changes the markup or the style and leaves `data.json`, `img/` and every other data file of the prototype as they are.
- A value that changes on a timer is not a live region, because a screen reader reads each tick aloud. Announce a change once, through the page's announcer, as `SequencedAnnouncement` does.
- An action that cannot work says why before the press: show the reason beside the control and tie it with `aria-describedby`, as `SettingsActions` does.
- For HTML, CSS and browser APIs, load the `modern-web-guidance` skill. The browser target is Baseline Widely available.
- A screen that the first design lacks is built from the design system to match the existing screens.
- Every changed screen is checked from screenshots in every theme before it lands (Review, step 6). Outside the roadmap list, the building agent decides the approval itself. A roadmap item that changes a screen waits for the owner's look ([the roadmap](../../roadmap.md#how-the-list-is-run)).

### Work per interaction

Before changing a list, a read, a timer or a layout measurement, name what can grow and what the interaction must update. Check that boundary in the running app and keep the evidence with the change.

- **Lists.** Compare a page with a long loaded list. Check order, overlap and the selected Item outside the current filter. A merge that scans the whole list once per row grows quadratically.
- **Reads.** Count requests while one answer is slow. Change a processing Item’s retry deadline and check that only its row updates. Change its title so it drops out of a search and check that the results refresh. Save reading progress while a list request is pending. Check that the late answer preserves the saved position. Switch Items mid-request and hide and restore the tab during polling.
- **Loading.** Hold the slow read in the browser. Check what remains visible and usable before release, then check focus and the final layout. A pending Look read can delay the Reader layout while the masthead already shows.
- **Layout.** Count measurements or writes on an unrelated block during a scroll. Recheck after a font or width change, when more than one block can need measurement.

## Finish

1. Run `pnpm lint:fix`. It also applies suggestion fixes, which can change behaviour, so read its diff and keep or revert each one.
2. Run `devenv tasks run ci:gate`.
3. Judge every comment the diff adds with the `comment-sicko` agent, and act on each verdict.
4. Search the docs, the README and the agent instructions for each symbol and GLOSSARY term the change touched, and fix each line the change made untrue.
5. Prove the change the way its caller meets it, and keep the command and its output as the artifact. A change that reaches an install target or a screen also gets `devenv tasks run smoke:worker` and `devenv tasks run smoke:container`. A change to tooling, config or scripts gets a run of that tool as its caller runs it, such as the edit hook fed a sample payload or a commit through the git hooks.

Done when all five pass on the final version of every changed file.

## Review

Each change gets one review from an agent that did not write it: the owner's global `code-reviewer` agent, which also runs a Codex review of the same change and merges both into one list. Where that agent is not installed, a Claude Opus session that did not write the change reviews it. The review runs on the owner's machine, never in CI ([CI, releases and rollback](../architecture/ci-releases-and-rollback.md), Secrets and forks). The session that owns the change runs step 1 before the review and steps 5 and 6 after it; the reviewer edits nothing and runs steps 2 to 4.

1. **Clean up the diff** for reuse, simplification, efficiency and altitude (`/simplify` in Claude Code, the `tidy` skill in Codex), and keep the cleanups that pass `devenv tasks run ci:gate`.
2. **Judge the diff in its final shape** with the `thermo-nuclear-code-quality-review` skill. Without it, check that the diff deletes layers instead of moving them, keeps files under 1000 lines, adds no special case to a shared path, types its boundaries, keeps logic in the module that owns its concept, and runs independent work in parallel.
3. **Judge every comment the diff adds** with the `comment-sicko` agent's keep-list and hunt, with a verdict for each.
4. **Check the diff against this page and [Testing](../testing.md):**
   - Apply [the independent state machine review](state-machines.md#before-delivery) to every lifecycle change.
   - Every source is cited.
   - Each new or changed module is deep, and each port has two production adapters, except the three exceptions. The `codebase-design` skill defines both.
   - TypeScript follows the `typescript-best-practices` skill.
   - The docs a changed symbol or behaviour touches are updated and still true.
   - Docs, the commit message and the PR body follow the Docs rules above.
   - Every new or changed product text follows the Interface voice of [the product brief](../../PRODUCT.md).
   - Each suppression is justified.
   - Each test is allowed by Testing.
   - For screen changes, compare the evidence under Work per interaction with the requests and layout work the change triggers. Check sibling paths for the same repeated work.
   - The Finish artifact ran on the final files.

   When you find a fault once, search the diff and the modules beside it for the same shape and list each match.
5. **Fix every finding**, low ones included, and every comment verdict, then compare the fixed change with the reviewed one with `git range-diff`. Repeat review for changed transitions or proofs. Other fixes need no second review.
6. **Check screens.** When the change touches what a screen shows, the gate runs the `design:check` task. Check screenshots of each changed part in every theme before landing, as the pull request template asks. The `agent-browser` skill, Images on GitHub, says how to attach them to the pull request.
