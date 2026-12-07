# Development environment

devenv owns everything a contributor or CI runs. You need Nix, devenv and direnv, and run `direnv allow` once for each clone or worktree. The agent edit hook finds Node through that shell, and the git hooks run through the `with-node` script of the devenv configuration.

## What devenv provides

| Feature | What it does |
|---|---|
| `languages.javascript`, `packages` | `nodejs_26`, and pnpm through corepack, so the shell, CI and Workers Builds run the pnpm version of `packageManager` |
| `processes` | `devenv up` starts the Node server, the Vite web app (it proxies `/api` to that server) and `wrangler dev`, each on its own allocated port. `devenv processes list` prints the ports, and any number of worktrees can run at once |
| `scripts` | `worker-local <state dir> <port> [flags]` applies the D1 migrations and starts `wrangler dev --local` |
| `tasks` | the gate, the builds, the smoke and live runs (below) |
| `git-hooks` | before each commit, `oxlint --fix` and `oxfmt` on the staged files. Before each push, `pnpm run check` and `pnpm test` |
| `env` | `CONTAINERS_STORAGE_CONF` and the Playwright browser path (below) |

`worker-local` is the one script. The `worker` process runs it on a persistent state folder, and the Playwright `webServer` runs it on a fresh one.

## Tasks

`devenv tasks run ci:gate` is the gate. It runs `ci:check`, `ci:test`, `ci:build`, `ci:audit`, `design:check` and `extension:package`. `devenv test` is not the gate, because it also starts the dev processes. It does run the commit hooks on every file.

`devenv tasks list` shows every task. [Testing](testing.md) lists the smoke and live runs, and [CI, releases and rollback](ci-releases-and-rollback.md) describes the jobs that run them.

`devenv tasks run x-api:probe` sends one capped probe to the X API with the owner's Bearer token, and its requests can spend the owner's X credit. [CI, releases and rollback](ci-releases-and-rollback.md#x-api-probe) says who runs it and how. It needs `X_API_PROBE`, `X_API_POST_IDS`, `X_API_CAP_USD`, `X_API_CAP_POSTS`, `X_API_BEARER_TOKEN` and `X_API_RUNS_DIR` in its environment, and `X_API_DRY_RUN=1` prints the plan without a request to X; for S4 and S5 it also starts and stops the local Instance against a port that never connects. The task builds no web app. [CI, releases and rollback](ci-releases-and-rollback.md#x-api-probe) describes each variable and the caps.

## Corepack and Node

Corepack comes from the unmodified `pkgs.corepack`, whose launcher uses Node 24. App commands still use `nodejs_26`. `cache.nixos.org` serves the unmodified package, so a cold runner skips its build and install checks. Overriding Corepack to use Node 26 changes its derivation and loses that.

## Playwright browsers

The npm `@playwright/test` version must match nixpkgs' `playwright-driver`, so the shell takes the browsers from nixpkgs. The `playwright-driver.browsers` override turns off Firefox and WebKit, because both smoke specs and the Extension's package command drive Chromium only. The shell keeps Chromium, its headless shell and ffmpeg. The override cuts the profile's closure by about 1 GiB.

## README screenshots

`node tools/readme-images/build.ts` makes every screenshot the README shows again. It needs ImageMagick with WebP support (`magick`) on the `PATH`, which the dev shell does not provide. The tool checks for `magick` before it builds the app, and it replaces the images only after the last one succeeds.

The tool starts the Node target on a free port with an empty temporary data folder, a random owner password and a random setup code. The Instance listens on the loopback interface only, until the run ends. It gets a `PATH` that holds only the directory of the Node binary and a temporary `HOME`, so it finds none of the AI command-line tools installed on your machine.

Every made-up Item in `ITEMS` carries a caller-sent Digest, so no Provider writes a Digest. A Topic overview and a Related Items pick need a Provider, so the tool saves an OpenAI-compatible Provider that points at a stub on the loopback address. The stub answers those two AI tasks with fixed text. When several Items match an overview sentence, the stub cites them in the order the seed saved them. It calls no model, and nothing is billed. The run sends no data to a host outside your machine: it finishes in a network namespace that holds only the loopback interface, where Chromium's one outside call, a UDP `connect` that tests for an IPv6 route, sends nothing. The names in the library cannot exist on the real sites: X handles longer than 15 characters, Reddit user names longer than 20, subreddit names longer than 21, and the name of a made-up publication as an article's author.

No capture saves reading progress. The Reader saves it shortly after a scroll, so the Reader shot's scroll could otherwise put a progress line on that Item's Grid card in one run and not in the next.

The browser time zone is UTC and its clock is fixed to the start of the run, and the posts are dated relative to that time. The Reader therefore reads "3d ago" for the Reddit thread on any run date. A run before January 4 (UTC) stops, because the label would then show a year. If capture crosses the UTC New Year, the tool discards the new screenshots.

The screenshots are not part of the gate. After a change to a screen, to the library data or to the look of the frame, run the command and commit the changed images with the change.

## Social preview image

`node tools/social-preview/build.ts` makes the social preview image again, beside the README screenshots. The image is the one a shared link to the repository shows. It holds the icon, the wordmark, two lines from the copy script, and the List of the seeded library of [README screenshots](#readme-screenshots), so it shows made-up Items only.

The image is a 1280 × 640 PNG for two reasons:

- GitHub takes a PNG, JPG or GIF under 1 MB and shows 1280 × 640 best ([Customizing your repository's social media preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)). The command fails at 1,000,000 bytes.
- For best display, Meta recommends an `og:image` of at least 1200 × 630, as close to 1.91:1 as possible. Its minimum is 200 × 200 ([Images in link shares](https://developers.facebook.com/docs/sharing/webmasters/images/)). A 1.91:1 crop of this image cuts about 29 px from each side, so keep every text farther than that from the sides.

If the run crosses the UTC New Year, the command keeps the old image, because a row could then show a date in place of "saved today".

The image is not part of the gate. After a change to the List row, the icon, the wordmark or the library data, run the command, look at the image, and commit it with the change. GitHub keeps its own copy and has no API that sets it, so upload the new image under **Social preview** in the repository's settings after the change lands.

## Podman storage and signature policy

- Storage. `CONTAINERS_STORAGE_CONF` points at a `storage.conf` that holds only an empty `[storage]` table. With the variable set, Podman reads no other `storage.conf`, so rootless Podman keeps its default paths on every host. Without it, Podman 6 takes `graphroot` from the host's `/etc/containers/storage.conf` for rootless runs too, and the GitHub `ubuntu-26.04` runner's file names `/var/lib/containers/storage`, which the runner user cannot write. The variable also hides your own `~/.config/containers/storage.conf` inside the shell. The source is `Options` in [containers/container-libs, storage v1.64.2](https://github.com/podman-container-tools/container-libs/blob/storage/v1.64.2/storage/types/options.go#L142), the storage version of Podman 6.1.4.
- Signature policy. Podman refuses to pull or build on a host where it finds no policy file; [containers-policy.json(5)](https://github.com/containers/image/blob/main/docs/containers-policy.json.5.md) names the places it reads. The image build tasks pass `--signature-policy` with a policy file from the Nix store, so the build needs none from the host. The start check pulls an image the host's store lacks without that flag, so that pull uses the host's own policy. On the GitHub runner the pull passed in the gate's `image` job on `main` on 2026-11-21, after the job removed every local image.
