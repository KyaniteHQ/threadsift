# Development environment

You need Nix, devenv and direnv. Run `direnv allow` once for each clone or worktree, because the agent edit hook finds Node through that shell.

## Tasks

`devenv test` is not the gate, because it also starts the dev processes.

## Git hooks

- **Not through prek's hook shims.** A hook shim of prek, the runner of the `git-hooks` module, hides the unstaged edits of the checkout for the whole run and keeps a patch file of each such run in `PREK_HOME` until `prek cache gc` deletes it after 30 days ([`STALE_PATCH_RETENTION`, prek 0.5.10](https://github.com/j178/prek/blob/v0.5.10/crates/prek/src/cli/cache_gc.rs#L55)). With prek 0.5.10 on 2026-12-08, a write to an edited file 3 s into a push run was reverted and the push failed. So every hook of the module is in the `manual` stage, for which devenv installs no hook shim, and the `hooks:install` task links `pre-commit` and `pre-push` in the hooks folder to this repository's hook scripts when the shell loads. The commit hook passes the staged paths to `prek run --files`, which hides nothing, and the push hook does not use prek.
- **The commit hook** checks a partly staged file as it is in the working tree. It runs the hook list of the checkout whose shell installed the hooks last, so a checkout whose own list is older or missing still gets the commit checks, and it needs the checkout's `node_modules`.
- **The push hook** checks a clean checkout of each pushed commit, so a push needs nothing from the checkout and unstaged or untracked files never decide the result. Its steps stop at the first failure. It runs `pnpm test` only for a push to `main` that changes a file outside the docs-only skip list, because `main` requires the CI `gate` before a branch merges and the tests would only repeat it. It runs nothing for `git push --no-verify`, a delete, a ref whose new commit the remote ref already holds, and a new branch other than `main` whose commit another remote-tracking branch holds.
- **A checkout older than these hooks** installs prek's hook shims again when its shell loads. prek then keeps these hooks as `pre-commit.legacy` and `pre-push.legacy` and runs them first, and the next shell load in a current checkout puts these hooks back.

## Dependency check before a run

`verifyDepsBeforeRun: error` in `pnpm-workspace.yaml` makes `pnpm run` and `pnpm exec` stop with "Run pnpm install" when `node_modules` is out of date, where pnpm's default installs first ([verifyDepsBeforeRun](https://pnpm.io/settings/build#verifydepsbeforerun)). On 2026-12-09 with pnpm 12.24.0, the default install in a checkout whose `node_modules` was a symlink to another checkout's pointed every package link of the other checkout into its own folder, and removing that checkout broke the other one in the middle of its test run.

- A new worktree, and a checkout after a pull that changes `pnpm-lock.yaml` or a `package.json`, needs `pnpm install --frozen-lockfile` before its first `pnpm run` or `pnpm exec`.
- When `node_modules` is a symlink, remove the symlink first, then install, because an install through the symlink rewrites the other checkout.

## Corepack and Node

Corepack comes from the unmodified `pkgs.corepack`, whose launcher uses Node 24. `cache.nixos.org` serves the unmodified package, so a cold runner skips its build and install checks. Overriding Corepack to use Node 26 changes its derivation and loses that.

## Playwright browsers

The npm `@playwright/test` version must match nixpkgs' `playwright-driver`, because the shell takes the browsers from nixpkgs. The override that turns off Firefox and WebKit cuts the profile's closure by about 1 GiB.

## Load the Extension in Firefox unattended

- Start `geckodriver --allow-system-access`. The switch enables Firefox's privileged browser UI context, which the add-on install needs ([geckodriver flags](https://firefox-source-docs.mozilla.org/testing/geckodriver/Flags.html#allow-system-access)).
- Create the session with the preference `extensions.webextOptionalPermissionPrompts` set to `false` in `moz:firefoxOptions.prefs`. It lets a trusted click grant optional permissions without a prompt.
- Install the Firefox ZIP of `pnpm --filter threadsift-extension run zip:firefox` with `POST /session/<id>/moz/addon/install` and the body `{"path": "<absolute zip path>", "temporary": true}`. The answer's `value` is the add-on ID, which must equal `browser_specific_settings.gecko.id` in the ZIP's manifest.

## README screenshots

`node tools/readme-images/build.ts` needs ImageMagick with WebP support (`magick`) on the `PATH`, which the dev shell does not provide.

The names in the made-up library cannot exist on the real sites: X handles longer than 15 characters, Reddit user names longer than 20, subreddit names longer than 21, and the name of a made-up publication as an article's author.

No capture saves reading progress. The Reader saves it shortly after a scroll, so the Reader shot's scroll could otherwise put a progress line on that Item's Grid card in one run and not in the next.

The screenshots are not part of the gate. After a change to a screen, to the library data or to the look of the frame, run the command and commit the changed images with the change.

## Social preview image

- GitHub takes a PNG, JPG or GIF under 1 MB and shows 1280 × 640 best ([Customizing your repository's social media preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)).
- For best display, Meta recommends an `og:image` of at least 1200 × 630, as close to 1.91:1 as possible ([Images in link shares](https://developers.facebook.com/docs/sharing/webmasters/images/)). A 1.91:1 crop of a 1280 × 640 image cuts about 29 px from each side, so keep every text farther than that from the sides.

The image is not part of the gate. After a change to the List row, the icon, the wordmark or the library data, run `node tools/social-preview/build.ts`, look at the image, and commit it with the change. GitHub keeps its own copy and has no API that sets it, so upload the new image under **Social preview** in the repository's settings after the change lands.

## Podman storage and signature policy

- Storage. Without `CONTAINERS_STORAGE_CONF`, Podman 6 takes `graphroot` from the host's `/etc/containers/storage.conf` for rootless runs too. The GitHub `ubuntu-26.04` runner's file names `/var/lib/containers/storage`, which the runner user cannot write. The variable also hides your own `~/.config/containers/storage.conf` inside the shell. The source is `Options` in [containers/container-libs, storage v1.64.2](https://github.com/podman-container-tools/container-libs/blob/storage/v1.64.2/storage/types/options.go#L142), the storage version of Podman 6.1.4.
- Signature policy. Podman refuses to pull or build on a host where it finds no policy file; [containers-policy.json(5)](https://github.com/containers/image/blob/main/docs/containers-policy.json.5.md) names the places it reads. The start check's pull of an image the host's store lacks uses the host's own policy. On the GitHub runner that pull passed in the gate's `image` job on `main` on 2026-11-21, after the job removed every local image.
