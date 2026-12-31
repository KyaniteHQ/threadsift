# Development environment

You need Nix, devenv and direnv. Run `direnv allow` once for each clone or worktree, because the agent edit hook finds Node through that shell.

## Install

- A new worktree, or a checkout whose lockfile or `package.json` changed, needs `pnpm install --frozen-lockfile` before any `pnpm run` or `pnpm exec`. pnpm stops instead of installing for you.
- When `node_modules` is a symlink, remove the link before you install. An install through it rewrites the other checkout.
- Leave Corepack as `pkgs.corepack` ships it. An override loses the binary cache and rebuilds it.
- The browsers, the Playwright version check and `NIXPKGS_GC_ROOT` come from `devenv/web` of the public repository `OmerFarukOruc/nixos-config`, at the commit that `devenv.yaml` pins. Keep `NIXPKGS_GC_ROOT`. It makes the shell refer to devenv's patched nixpkgs, so Nix garbage collection keeps that copy and the next evaluation does not have to unpack and patch nixpkgs again.

## Git hooks

The `hooks:install` task links this repository's own hook scripts when the shell loads. Do not go back to the hook shims of prek, the hook runner: a shim hides unstaged edits for the whole run, and once reverted a file that was edited during a push.

- The commit hook checks a partly staged file as it is in the working tree.
- The commit hook uses the hook list of the checkout whose shell loaded last, and needs `node_modules` in the checkout that commits.
- The push hook checks a clean checkout of each pushed commit, so unstaged and untracked files never decide the result.

## Lint and format

- The home-made checks and lint rules live in `tools/checks/`, and `check:size` counts every file there and `oxlint.config.ts`. They have a line limit, because they once grew to 52,000 lines, most of which guarded style and not saved data. Four parts stand outside it: the plan guard of the tests (`test/plan-guard.ts`), the reporter that fails a test file in which no test passes (`tools/test-passed-per-file.ts`), the check of the built Worker (`tools/check-worker-build.ts`) and the measuring code that the screen check shares with the screenshots (`tools/screenshots/measure.ts`).
- oxfmt skips Markdown, so `oxfmt --check` on a doc alone checks nothing and exits 2.
- Oxlint also does the type check. It hands it to `tsrs`, a Rust port of the TypeScript compiler, which it finds because the package is installed. `tsrs` follows a TypeScript release some days later, so a new `typescript` can be ahead of it. If the two disagree, `typescript` is right: put `oxlint-tsgolint` back and take `tsrs` out, with no other change.
- A preset update can silently turn a rule off. Compare `pnpm exec oxlint --print-config` before and after it, and restore each removed or loosened rule in `tools/checks/lint/preset-adjustments.ts`.
- `threadsift/state-owner` refuses recognized raw SQL writes and writes whose table it cannot identify, except in the modules listed in `unnamedTableWrites`. Review those exceptions and dynamically constructed SQL by hand.
- `check:writes` asks each write in `src` for a condition beyond its key, the Restore hold, the claim, the session or the earlier value that its function was handed, a raised `revision` in every table that has that column, and the use of its answer. A write that follows a test of a column that was read from its table also names that column in its condition or in a guard, unless the condition names the `revision` or the `generation`, or a column that every update of the tested one sets to more than `null`: it takes that column to change with the tested one, also when its value can stay. It follows a function of another module only when that function builds statements and does not run them, so review a test before a call of another module's writer by hand. It cannot tell whether a condition is the right one, whether a revision that lives in another table, such as `item_revisions`, had to rise too, whether a Digest that moves to a newer generation still covers the text, or what a write does whose table reaches it as a parameter, so review those by hand. It knows a claim by a type name with `Claim` or `Lease` and a session by the name `sessionId`, so keep those names. `evenIfOvertaken` marks a write that is right whatever changed since the read, or a value that the revision of its row does not cover.
- `test/check-writes-guards.test.ts` takes the guard, the condition, the raised revision or the hold away from each writer in `src` in memory and fails when `check:writes` stays silent. When it names a writer, repair the rule and not the test.
- `threadsift/no-item-insert` misses an aliased table, so check those inserts by hand.
- `threadsift/listed-file-deletes` follows a listing only inside one function, and knows a function that deletes by a name that starts with `delete`, `remove` or `drop`.
- `check:stored-state` follows every write of a table that `DERIVED_ROWS` names as a source up to the function that runs it, and refuses the function when it never writes the rows derived from that source. It also refuses a due job that nobody tells the job queue about and, in a table that has an owner, an end time that no query reads and a pause in the row of a sealed credential that no relation ends. It sees that a write is there, not whether its condition is right. A new table or wait reason does not compile until `DERIVED_ROWS` or `WAIT_ENDS` says what it follows from. A new column of a table that other rows follow from, a column that a function in `MADE_ROWS` or `DECIDED_WAITS` starts to read, and a table that a trigger starts to write fail the check until somebody has judged them. A function listed under `unaffected` also exempts its callers. A relation between other tables that nobody has written down stays unseen, and nothing asks whether a Restore must reset a new table.
- `oxlint.config.ts` stops every Oxlint run, `--fix` included, while a `tsconfig.json` does not parse or the generated `.wxt` tsconfig is missing. `tsrs` would otherwise check with default settings without saying so, and the fixer would rewrite valid code. Keep `requireTsconfigs` until `tsrs` reports a broken tsconfig itself.
- `check:automation` finds three mistakes: a secret in reach of a pull request run, a migration of a real database before the build, and a private file that the `Containerfile` copies into the image. The last two match text, so a new way to write an old mistake can pass: add the form to `tools/checks/automation.ts`.
- `check` does not run `typecheck`, because the lint already checks the types of every file.
- A shell edit, and every Codex edit, is first linted at the commit hook.

## The Worker with `cf`

- `cf` refuses to run in the root of a pnpm workspace that does not list the root, so `pnpm-workspace.yaml` lists `.`.
- `cf` builds and serves the Worker with the Cloudflare Vite plugin, which `vite.config.ts` adds to the web app of `vite.web.config.ts`. The container and the Node Instance build the web app alone, with `pnpm run build:web`.
- `cf dev` runs the Worker from its source and reloads it on a change. It takes the flags of Vite, such as `--port`, only after `--`. It reads secrets from `.dev.vars` and keeps its data in `.cloudflare/state`.
- A local server gives the Worker only the names in `.dev.vars` that `cloudflare.config.ts` declares. The mode `development`, which `cf dev` uses, declares `SETUP_CODE` and `THREADSIFT_SECRET_KEY`. To try another variable, declare it there for the run.
- Keep `remoteBindings: false`, so that no binding of a local Worker reaches the Cloudflare account.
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
