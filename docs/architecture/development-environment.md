# Development environment

You need Nix, devenv and direnv. Run `direnv allow` once for each clone or worktree, because the agent edit hook finds Node through that shell.

## Install

- A new worktree, or a checkout whose lockfile or `package.json` changed, needs `pnpm install --frozen-lockfile` before any `pnpm run` or `pnpm exec`. pnpm stops instead of installing for you.
- When `node_modules` is a symlink, remove the link before you install. An install through it rewrites the other checkout.
- Leave Corepack as `pkgs.corepack` ships it. An override loses the binary cache and rebuilds it.
- Keep `NIXPKGS_GC_ROOT`. It makes the shell refer to devenv's patched nixpkgs, so Nix garbage collection keeps that copy and the next evaluation does not have to unpack and patch nixpkgs again.

## Git hooks

The `hooks:install` task links this repository's own hook scripts when the shell loads. Do not go back to the hook shims of prek, the hook runner: a shim hides unstaged edits for the whole run, and once reverted a file that was edited during a push.

- The commit hook checks a partly staged file as it is in the working tree.
- The commit hook uses the hook list of the checkout whose shell loaded last, and needs `node_modules` in the checkout that commits.
- The push hook checks a clean checkout of each pushed commit, so unstaged and untracked files never decide the result.

## Lint and format

- oxfmt skips Markdown, so `oxfmt --check` on a doc alone checks nothing and exits 2.
- Oxlint also does the type check. It hands it to `tsrs`, a Rust port of the TypeScript compiler, which it finds because the package is installed. `tsrs` follows a TypeScript release some days later, so a new `typescript` can be ahead of it. If the two disagree, `typescript` is right: put `oxlint-tsgolint` back and take `tsrs` out, with no other change.
- A preset update can silently turn a rule off. Compare `pnpm exec oxlint --print-config` before and after it, and restore each removed or loosened rule in `tools/oxlint/preset-adjustments.ts`.
- `threadsift/state-owner` refuses recognized raw SQL writes and writes whose table it cannot identify, except in the modules listed in `unnamedTableWrites`. Review those exceptions and dynamically constructed SQL by hand.
- The rules for the web app and the Extension, such as `threadsift/live-region`, `threadsift/key-handler` and `threadsift/id-reference`, read one file at a time. They miss a component that a parent in another file mounts late, so listen to such a message by hand.
- `check:focus` reads the stylesheets, and the class strings in `web/src` for a utility that drops the outline. A page heading or `<main>` that a script focuses may draw no ring; every other element keeps a mark that forced colours show.
- `check:writes` asks each write in `src` for a condition beyond its key, the Restore hold, the claim, the session or the earlier value that its function was handed, a raised `revision` in every table that has that column, and the use of its answer. A write that follows a test of a column that was read from its table also names that column in its condition or in a guard, unless the condition names the `revision` or the `generation`, or a column that every update of the tested one sets to more than `null`: it takes that column to change with the tested one, also when its value can stay. It follows a function of another module only when that function builds statements and does not run them, so review a test before a call of another module's writer by hand. It cannot tell whether a condition is the right one, whether a revision that lives in another table, such as `item_revisions`, had to rise too, whether a Digest that moves to a newer generation still covers the text, or what a write does whose table reaches it as a parameter, so review those by hand. It knows a claim by a type name with `Claim` or `Lease` and a session by the name `sessionId`, so keep those names. `evenIfOvertaken` marks a write that is right whatever changed since the read, or a value that the revision of its row does not cover.
- `test/check-writes-guards.test.ts` takes the guard, the condition, the raised revision or the hold away from each writer in `src` in memory and fails when `check:writes` stays silent. When it names a writer, repair the rule and not the test.
- `threadsift/no-item-insert` misses an aliased table, so check those inserts by hand.
- `threadsift/listed-file-deletes` follows a listing only inside one function, and knows a function that deletes by a name that starts with `delete`, `remove` or `drop`.
- `threadsift/canonical-number` accepts a digit pattern before a conversion, although `016` passes most of them, so read an id or a cursor with `CanonicalNumberTextSchema`.
- The `threadsift` rules for `web/src` know a state, a timer and a storage write by names such as `useState`, `useAfter`, `useLatest` and `setItem`. A helper with another name hides its callers from the rule, so change the rule in the same commit.
- `check:type-scale` measures each size that a stylesheet sets, at every browser font from 9 to 24 px and at window widths from 320 to 1920 px, for each pair of Look settings. It reads what surrounds a text from its selector alone, takes a container to be as wide as the window, and knows a lower heading only as `h3` to `h6` or `.h-2` and `.h-3`. `KNOWN` in `tools/check-type-scale.ts` lists the headings that leave their order at 16 px; the owner decides about those sizes.
- `threadsift/test-cleanup`, `threadsift/test-wait` and `threadsift/playwright-measure` follow a called helper by name through relative imports. They miss a helper that is a method of an object, so check those by hand. `threadsift/playwright-step-order` accepts a positive `expect` after a held answer is released. When the claim already held before, wait for the answer itself.
- The rules about the edges of the server, such as `bounded-waits` and `caught-error-read`, read one file at a time. They follow a constant or a function of that file. Through an import they follow only `kept-promise`, which looks up whether the imported function returns a promise. `scan-in-loop` sees `includes` and `indexOf` only on a value that the same file shows to be a list, because a text has them too.
- `threadsift/test-cleanup` knows a cleanup by its name and does not see state that a test sets back, `threadsift/test-wait` knows a sleep that orders work only when a constant holds the started work, `threadsift/stop-is-final` knows a method that starts again on purpose by names such as `start` and `open`, and `threadsift/finish-reason` knows a model call by the names of the AI SDK, by `run` with `messages` or `prompt`, and by `choices[0]`. Check other forms by hand.
- The rules in `web/src` about requests, such as `threadsift/late-answer`, tell a read from a write by the text of the request function, up to five calls deep. They follow a local function, a wrapper such as `useCallback` and what a hook returns. They miss a request that arrives as a prop or a parameter, so check those by hand.
- `threadsift/retry-after-reader` and `threadsift/service-limit` go by names: a header value that another module passes in under another name, or a limit without the name of its Source or platform, passes.
- `check:restated` compares the lists of hosts, paths and words under `src/` and `web/src/`. Two lists of words count as one when they hold the same words in the same order, or four shared words and one more. It follows constants of the same file only, and lists of one file are not compared with each other. Give a second list an order of its own, such as an order of work, and it passes. The Extension keeps its own two loopback hosts, because it takes no address at `[::1]`.
- `check:core-layout` refuses a table that is named as text in raw SQL unless `tools/core-layout.json` lists the module as its owner or reader. It looks for a table name after `from`, `join`, `into` or `update` anywhere in a file, so a sentence can set it off too.
- `check:stored-state` follows every write of a table that `DERIVED_ROWS` names as a source up to the function that runs it, and refuses the function when it never writes the rows derived from that source. It also refuses a due job that nobody tells the job queue about, an end time that no query reads, and a pause in the row of a sealed credential that no relation ends. It sees that a write is there, not whether its condition is right. A new table or wait reason does not compile until `DERIVED_ROWS` or `WAIT_ENDS` says what it follows from. A new column of a table that other rows follow from, a column that a function in `MADE_ROWS` or `DECIDED_WAITS` starts to read, and a table that a trigger starts to write fail the check until somebody has judged them. A function listed under `unaffected` also exempts its callers. A relation between other tables that nobody has written down stays unseen, and nothing asks whether a Restore must reset a new table.
- `threadsift/one-sided-age` and `threadsift/elapsed-clock` recognize the present by `now` or `Date`, and a stored time by a name such as `updatedAt` or by being the only value left in the comparison. They follow a constant of the same file and miss a time or an age that another function returns. A cleanup that deletes the owner's work compares with `keptLongEnough`: a time in the future does not say how old the work is, so the cleanup waits rather than delete a fresh Export or upload.
- `threadsift/no-module-state` allows a `WeakMap`, and a `Map` that only remembers what a synchronous function returned for the same arguments.
- `check:rejections`, `check:extension-state` and `check:tab-code` follow calls by function name through `extension/lib` and `extension/entrypoints`. They do not follow a port into the worker or a method of an object, so check what happens behind those by hand.
- `oxlint.config.ts` stops every Oxlint run, `--fix` included, while a `tsconfig.json` does not parse or the generated `.wxt` tsconfig is missing. `tsrs` would otherwise check with default settings without saying so, and the fixer would rewrite valid code. Keep `requireTsconfigs` until `tsrs` reports a broken tsconfig itself.
- `check:automation` reads the workflows, the scripts, `devenv.nix`, the `Containerfile` and every `tsconfig.json`. Most of its rules match text, so a new way to write an old mistake can pass: add the form to `tools/workflow-rules.ts`, `tools/command-rules.ts` or `tools/setup-rules.ts`.
- `check` does not run `typecheck`, because the lint already checks the types of every file.
- A shell edit, and every Codex edit, is first linted at the commit hook.

## The Worker with `cf`

- `cf` refuses to run in the root of a pnpm workspace that does not list the root, so `pnpm-workspace.yaml` lists `.`.
- `cf` builds and serves the Worker with the Cloudflare Vite plugin, which `vite.config.ts` adds to the web app of `vite.web.config.ts`. The container and the Node Instance build the web app alone, with `pnpm run build:web`.
- `cf dev` runs the Worker from its source and reloads it on a change. It takes the flags of Vite, such as `--port`, only after `--`. It reads secrets from `.dev.vars` and keeps its data in `.cloudflare/state`.
- A local server gives the Worker only the names in `.dev.vars` that `cloudflare.config.ts` declares. The mode `development`, which `cf dev` uses, declares `SETUP_CODE` and `THREADSIFT_SECRET_KEY`. To try another variable, declare it there for the run.
- Keep `remoteBindings: false`: without it a local Worker reaches Workers AI, which bills the owner.
- The Restore tests start Miniflare for their local bindings; keep it on the version that `cf` installs.

## Load the Extension in Firefox unattended

1. Build it with `pnpm --filter threadsift-extension run zip:firefox`.
2. Start `geckodriver --allow-system-access`, which the add-on install needs.
3. Create the session with the preference `extensions.webextOptionalPermissionPrompts` set to `false`, so a trusted click grants optional permissions without a prompt.
4. Send `POST /session/<id>/moz/addon/install` with `{"path": "<absolute zip path>", "temporary": true}`.

## README and social preview images

No check covers these images. After a change to a screen they show, to the made-up library or to the look, run the tool, look at every image and commit the images with the change.

- `node tools/readme-images/build.ts` also draws the Style tiles in Settings.
- `node tools/social-preview/build.ts` draws the social preview. GitHub has no API for it, so upload the new image by hand in the repository settings. Keep text 30 px away from the left and right edges, because some sites crop them.
- A made-up name must be impossible on the real site: an X handle over 15 characters, a Reddit user over 20, a subreddit over 21.

## UI notes

`node tools/ui-notes/serve.ts` starts a copy of the app on which the owner clicks an element, writes a note and copies the notes into any agent. It prints an https link that opens on every device of his tailnet for 12 hours, signed in as the made-up owner. Stop it with SIGINT or SIGTERM.

- Its dev server serves the checkout's source to every device on the link. So it must keep refusing the private docs, the prototype's data and `.env` files.
- It must also refuse requests from another origin before the proxy, because the proxy gives every request the Instance's own origin.
- Load the toolbar from this launcher only ([why](decisions-and-evidence.md#ui-notes-tool)).
- The notes stay in one browser, for one link and one route. A new start can get another link, which shows none of the earlier notes.
- The toolbar works in desktop browsers only.

## Cloud sessions

- **Claude Code on the web.** The setup script is in the environment settings on claude.ai, not in this repository. It installs `threadsift-task`, which runs `gate`, `smoke:worker`, `container:build` and `smoke:container`. It uses no Nix or devenv, and `smoke:container` runs on the VM's own Docker: the VM has only cgroups v1, which Podman 6 refuses, and Ubuntu's Podman 4 cannot build the `Containerfile` and removes Docker when it is installed. It installs the push hook but no commit hook.
- **Amp orb.** `.agents/setup` and `.agents/resume` prepare it. Leave the pre-setup script in the Amp project settings empty, because the one stored there overwrote `.agents/resume`. The agent's shell has no devenv environment, so use `devenv shell -- <command>`. `smoke:container` does not run in a self-hosted orb, which refuses new user namespaces.
- **Do not delete two odd lines.** `.gitignore` re-includes `.envrc`, because Amp ignores `.env*` and the Extension package refuses an ignored file. The 1 MiB file that `.agents/resume` writes keeps the tests off a `/dev/shm` that forbids running scripts.
