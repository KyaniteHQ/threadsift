# Development environment

You need Nix, devenv and direnv. Run `direnv allow` once for each clone or worktree, because the agent edit hook finds Node through that shell.

## Tasks

`devenv test` is not the gate, because it also starts the dev processes.

## Git hooks

- **Not through prek's hook shims.** A hook shim of prek, the runner of the `git-hooks` module, hides the unstaged edits of the checkout for the whole run and keeps a patch file of each such run in `PREK_HOME` until `prek cache gc` deletes it after 30 days ([`STALE_PATCH_RETENTION`, prek 0.5.10](https://github.com/j178/prek/blob/v0.5.10/crates/prek/src/cli/cache_gc.rs#L55)). With prek 0.5.10 on 2026-12-08, a write to an edited file 3 s into a push run was reverted and the push failed. So every hook of the module is in the `manual` stage, for which devenv installs no hook shim, and the `hooks:install` task links `pre-commit` and `pre-push` in the hooks folder to this repository's hook scripts when the shell loads. The commit hook passes the staged paths to `prek run --files`, which hides nothing, and the push hook does not use prek.
- **The commit hook** checks a partly staged file as it is in the working tree. It runs the hook list of the checkout whose shell installed the hooks last, so a checkout whose own list is older or missing still gets the commit checks, and it needs the checkout's `node_modules`.
- **The push hook** checks a clean checkout of each pushed commit, so a push needs nothing from the checkout and unstaged or untracked files never decide the result.
- **A checkout older than these hooks** installs prek's hook shims again when its shell loads. prek then keeps these hooks as `pre-commit.legacy` and `pre-push.legacy` and runs them first, and the next shell load in a current checkout puts these hooks back.

## Dependency check before a run

`verifyDepsBeforeRun: error` in `pnpm-workspace.yaml` makes `pnpm run` and `pnpm exec` stop with "Run pnpm install" when `node_modules` is out of date, where pnpm's default installs first ([verifyDepsBeforeRun](https://pnpm.io/settings/build#verifydepsbeforerun)). On 2026-12-09 with pnpm 12.24.0, the default install in a checkout whose `node_modules` was a symlink to another checkout's pointed every package link of the other checkout into its own folder, and removing that checkout broke the other one in the middle of its test run.

- A new worktree, and a checkout after a pull that changes `pnpm-lock.yaml` or a `package.json`, needs `pnpm install --frozen-lockfile` before its first `pnpm run` or `pnpm exec`.
- When `node_modules` is a symlink, remove the symlink first, then install, because an install through the symlink rewrites the other checkout.

## Corepack and Node

Corepack comes from the unmodified `pkgs.corepack`, whose launcher uses Node 24. `cache.nixos.org` serves the unmodified package, so a cold runner skips its build and install checks. Overriding Corepack to use Node 26 changes its derivation and loses that.

## Playwright browsers

The override that turns off Firefox and WebKit cuts the profile's closure by about 1 GiB.

## Local Worker warnings

- **`AI bindings always access remote resources` stays.** Workers AI has no local simulation, so `wrangler dev --local` warns while the `AI` binding has no `remote` setting ([Wrangler configuration, Workers AI](https://developers.cloudflare.com/workers/wrangler/configuration/)). Setting `remote: true` would silence it, but no run has shown that `--local` then stays offline, and no smoke may call Workers AI.
- **`Scheduled Workers are not automatically triggered during local development` stays.** Wrangler does not run `triggers.crons` automatically in local development ([Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)). `--test-scheduled` would silence the warning and add a route that nothing here calls.

## Load the Extension in Firefox unattended

- Start `geckodriver --allow-system-access`. The switch enables Firefox's privileged browser UI context, which the add-on install needs ([geckodriver flags](https://firefox-source-docs.mozilla.org/testing/geckodriver/Flags.html#allow-system-access)).
- Create the session with the preference `extensions.webextOptionalPermissionPrompts` set to `false` in `moz:firefoxOptions.prefs`. It lets a trusted click grant optional permissions without a prompt.
- Install the Firefox ZIP of `pnpm --filter threadsift-extension run zip:firefox` with `POST /session/<id>/moz/addon/install` and the body `{"path": "<absolute zip path>", "temporary": true}`. The answer's `value` is the add-on ID, which must equal `browser_specific_settings.gecko.id` in the ZIP's manifest.

## README screenshots

The names in the made-up library cannot exist on the real sites: X handles longer than 15 characters, Reddit user names longer than 20, subreddit names longer than 21, and the name of a made-up publication as an article's author.

The article pictures of the made-up library are generated images with no text and no logos, cropped to 1200 × 630.

No capture saves reading progress. The Reader saves it shortly after a scroll, and an Item that fits on one screen saves 100 when the Reader opens it, so either could otherwise put a progress line on that Item's Grid card in one run and not in the next.

The screenshots are not part of the gate. After a change to a screen, to the library data or to the look of the frame, run the command and commit the changed images with the change.

## Social preview image

- GitHub takes a PNG, JPG or GIF under 1 MB and shows 1280 × 640 best ([Customizing your repository's social media preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)).
- For best display, Meta recommends an `og:image` of at least 1200 × 630, as close to 1.91:1 as possible ([Images in link shares](https://developers.facebook.com/docs/sharing/webmasters/images/)). A 1.91:1 crop of a 1280 × 640 image cuts about 29 px from each side, so keep every text farther than that from the sides.

The image is not part of the gate. After a change to the List row, the icon, the wordmark or the library data, run `node tools/social-preview/build.ts`, look at the image, and commit it with the change. GitHub keeps its own copy and has no API that sets it, so upload the new image under **Social preview** in the repository's settings after the change lands.

## UI notes

UI notes let the owner click an element or drag over an area of a running copy of the app and write a note. The owner presses the toolbar's **Copy** button and pastes the notes, as Markdown, into any agent. The toolbar is the `agentation` package at 3.1.2, and it has no server: it keeps the notes in the browser ([Decisions and evidence](decisions-and-evidence.md#ui-notes-tool) says why).

Start it with `node tools/ui-notes/serve.ts` and stop it with SIGINT or SIGTERM. The launcher's check that port 5174 is free holds no port: the dev server binds 5174 with `strictPort` only after the build and the seed, so a launcher that starts while another is still building fails later, at the build or at that bind.

- **The link.** `show 5174`, the command of the owner's development server that publishes a local port as an https link on the owner's tailnet, makes it. The link opens signed in as the made-up library's owner on every tailnet device for 12 hours, without a login. The launcher stops the link when it stops, and only when `show --list` still names that link, because `show` ends a publication after 12 hours and reuses its port. The dev server serves the checkout's source to every device on the link, so `server.fs.deny` refuses the private docs folder, the prototype's saved data and images, and Vite's secret patterns such as `.env`. The launcher may run from any checkout, the main one included.
- **Requests from another origin.** The proxy gives the Instance its own origin, so the Instance's check of a write from another origin would pass every request. The dev server therefore refuses a request from another origin on the proxied paths before the proxy adds anything.
- **No sign-out.** The proxy always sends the seeded cookie, so a real sign-out would end the session for good: the owner key cannot start a new one through the proxy. The dev server therefore answers the sign-out routes itself and drops `Set-Cookie` from the Instance's answers.
- **The owner key.** The launcher prints the path of a mode 0600 file that holds the key of the new Instance, never the key.
- **Notes stay in one browser, on their route.** The toolbar keeps its notes in the browser's local storage for each origin, apart for each pathname and hash, and **Copy** copies the notes of the route on screen. `show` takes the first free port from 8900, so when another publication holds 8900 at the next start, the link has another origin and shows none of the earlier notes. The app changes route with `history.pushState`, which fires no `popstate`, so `mountUiNotes` renders the toolbar with Agentation's `useHashLocation` and a `key` that follows the Navigation API's `currententrychange` event, and the toolbar starts again on each committed route. Without the key it keeps showing the first route's notes.
- **Only this launcher loads the toolbar.** The production build, `devenv up`, the smoke, the README screenshots and the layout-shift sweep never load it.
- **The toolbar follows the open modal.** The Sheet, the Delete dialog and the panels use `showModal()`, which makes the rest of the page inert, so the toolbar moves into the topmost open modal and back to `document.body` when the last one closes.
- **Keys.** While the toolbar is expanded, Agentation takes the single keys P and L, and once a note exists also C, H, S and X. Then the Reader's C (Contents) does nothing, so collapse the toolbar to use it. With no note, or with the toolbar collapsed, C opens Contents. Observed on 2026-12-11 with the launcher's link in Chromium.
- **Desktop browsers only.** Agentation supports no touch browser.

## Podman storage and signature policy

- Storage. Without `CONTAINERS_STORAGE_CONF`, Podman 6 takes `graphroot` from the host's `/etc/containers/storage.conf` for rootless runs too. The GitHub `ubuntu-26.04` runner's file names `/var/lib/containers/storage`, which the runner user cannot write. The variable also hides your own `~/.config/containers/storage.conf` inside the shell. The source is `Options` in [containers/container-libs, storage v1.64.2](https://github.com/podman-container-tools/container-libs/blob/storage/v1.64.2/storage/types/options.go#L142), the storage version of Podman 6.1.4.
- Signature policy. Podman refuses to pull or build on a host where it finds no policy file; [containers-policy.json(5)](https://github.com/containers/image/blob/main/docs/containers-policy.json.5.md) names the places it reads. The start check's pull of an image the host's store lacks uses the host's own policy. On the GitHub runner that pull passed in the gate's `image` job on `main` on 2026-11-21, after the job removed every local image.

## Cloud sessions

A Claude Code cloud session runs in a Firecracker VM whose container is built fresh for each session. The setup script of the owner's `threadsift` cloud environment prepares it. The script is stored in the environment's settings on claude.ai, not in this repository, so change it there. It runs as root before the session starts. It installs Node, Podman and devenv, fills Nix's caches with the devenv inputs, configures Podman, and installs `threadsift-task`, a command that runs `gate`, `smoke:worker`, `container:build` and `smoke:container`.

On 2026-12-18, a fresh session ran `threadsift-task gate` in 5 min 28 s, and `threadsift-task smoke:worker` and `threadsift-task smoke:container` each passed 5 of 5. Its checkout and `devenv.lock` stayed unchanged.

- **devenv inputs.** The session's GitHub proxy answers 403 to an archive download from a repository that is not attached to the session, and Nix fetches a locked `github:` input as such an archive. A plain `git fetch` of the same commit works. So the script fetches each GitHub input of `devenv.lock` with git and adds its tree to Nix's tarball cache. It also writes the commit's tree hash and `lastModified` to Nix's fetcher cache, then checks the input's NAR hash with `builtins.fetchTree`. Nix 2.34 then reads the input from those caches. A store path alone is not enough: Nix still downloads a GitHub input whose fetcher cache entries are missing. When the prefetch fails, the script prints a warning and the session still starts, but `devenv` may not.
- **Podman 5, not 6.** The VM mounts only cgroups v1 hierarchies. Podman 6 refuses to start on cgroups v1, and Podman 5 only warns. So the script installs Podman from nixos-26.05 (5.8.11), not from nixos-26.11 (6.2.1), and `threadsift-task` puts it ahead of Ubuntu's Podman on the `PATH`. Ubuntu's Podman 4.9.3 cannot build the `Containerfile`, because it lacks `COPY --parents`.
- **Resource limits.** Without `default_ulimits` in `containers.conf`, the container start fails with "error setting rlimit type 7: operation not permitted". The script sets `nofile` and `nproc` to the VM's hard limits.
- **Port reservation off.** Podman runs as root here, and rootful Podman makes conmon hold a listening host socket for each published port that never accepts a connection. A connection that arrives before netavark adds its forwarding rule then hangs. Playwright's readiness probe sends no request timeout, so `smoke:container` hung for its whole 60 s web server timeout. `enable_port_reservation = false` under `[engine]` in `containers.conf` removes the socket. The GitHub runner runs Podman rootless and needs no such setting.
- **Container build through the proxy.** Outbound HTTPS goes through the session's proxy, with its own CA. `container:build` passes the proxy, its CA and HTTPS package sources to `apt` in the build with read-only volumes, so the image gets none of them.

## Amp orbs

An Amp orb is a Debian sandbox for one agent thread. Either Amp or a self-hosted orb provider hosts it. Amp runs `.agents/setup` when it prepares an orb, saves the result as a snapshot, and runs `.agents/resume` at each start and wake ([Customizing orbs](https://ampcode.com/docs/orbs/customizing)). Both scripts stop when `AMP_ORB` is not 1, because they change the Nix configuration, `~/.local/bin` and the login profile of the user who runs them.

Leave the pre-setup script in the Amp project settings empty. Amp runs it before `.agents/setup`, and the script that was stored there writes its own `.agents/resume` over the tracked one.

The two kinds gave different results on 2026-12-22, both at size `a1.medium`. The self-hosted orbs had more CPUs and memory, so the times do not compare the two kinds. They all ran on one container host, so another provider can differ. The setup times come from `~/.cache/amp/logs/setup.log`.

| | Amp-hosted | Self-hosted |
|---|---|---|
| Setup from the base image | about 100 s | 123 s |
| `devenv tasks run ci:gate` | passed in 285 s | passed in 289 s to 383 s |
| `smoke:worker` | passed | passed |
| `smoke:container` | fails | fails |
| `/dev/shm` | 3.9 GiB, programs can run | 1 GiB, `noexec` |
| systemd and Docker | work | do not work |

- **`smoke:container` fails in both kinds of orb, for different reasons.** Run it in CI or on another machine.
  - On an Amp-hosted orb, rootless Podman stops because `newuidmap` is missing. The smoke passed there after three changes by hand, which the scripts do not make: install the `uidmap` package, set `cgroup_manager = "cgroupfs"` and `events_logger = "file"` under `[engine]` in `containers.conf`, and make `/dev/net/tun` writable for the user.
  - On the self-hosted orb, rootless Podman stopped with `cannot clone: Operation not permitted`, because the container refuses user namespaces. `sudo dockerd` stopped with `failed to create NAT chain DOCKER`, because root may not change the network. No setup script can lift either limit.
- **The agent's shell gets `devenv`, not the devenv environment.** That shell does not read `~/.bash_profile`, so the setup links `devenv` and `direnv` into `~/.local/bin`, which is on its `PATH`. Plain `node` and `pnpm` there are the orb's own. Use `devenv shell -- <command>` or `devenv tasks run <task>`. A login shell in the checkout loads the whole environment.
- **`.agents/resume` adds the login hook, not the setup.** Amp resets the shell profiles when it saves a shared snapshot and keeps only the `PATH` folders they add. The hook drops the direnv state that it inherits, because `/etc/profile` resets `PATH` and direnv would otherwise see nothing to load.
- **A 1 MiB file keeps `pnpm test` off the 1 GiB `noexec` `/dev/shm`.** The Grok Bot script tests run scripts from their scratch folder, which fails on the self-hosted orb's `noexec` mount. `pnpm test` uses `/dev/shm` only when 1 GiB is free, and that mount is exactly 1 GiB, so the file that `.agents/resume` writes sends the tests to `/tmp`. The file does not help on a `noexec` mount with more than 1 GiB free. The Amp-hosted `a1.medium` orb got no file, and its tests passed in `/dev/shm`.
- **`.gitignore` includes `.envrc` again.** Amp adds `.env*` to `.git/info/exclude`, which matches the tracked `.envrc`, and `extension:package` refuses a source archive that holds an ignored file. A `.gitignore` rule wins over `info/exclude`.
- **The setup deletes one line of `.git/info/exclude`.** The script that was stored in the project settings listed `/.agents/resume` there, and older snapshots still hold the line. `extension:package` then fails, because `git check-ignore --no-index` reports a tracked file too. Amp builds on one base image for at most 72 hours, so the deletion can go three days after the stored script is cleared.
