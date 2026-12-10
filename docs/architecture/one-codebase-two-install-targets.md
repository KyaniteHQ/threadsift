# One codebase, two install targets

The app is one core with ports, and each install target supplies an adapter for each port. A port is a typed interface that the core calls, and an adapter is the target's implementation of it.

## Rules for adapters

- Core rules stay in the core. An adapter supplies only what its runtime alone can do. The lint bans runtime modules in the core but does not enforce this rule.
- Ports reach routes through `createApp(ports)`, never through `c.env`, because `c.env` holds Worker bindings on Cloudflare and Node's request and response on Node.

## Accepted exceptions to the two-adapter rule

A port exists only when two production adapters need it. Four fields of `Ports` have one adapter or none, for these reasons:

| Field | Why it has fewer than two adapters |
|---|---|
| `crypto` | One adapter serves both targets, because the Worker runs `node:crypto` through `nodejs_compat`. The port exists because the lint bans `node:` imports in the core, the features and the HTTP layer. |
| `fetchers` | A list, not a behaviour port. The Worker has no plug-in loader, so no second production adapter can exist. A wrapper that made the empty Worker list look like a second adapter would exist only for tests. |
| `xFetcher` | Only the container has the grok X fetcher. The Grok Bot is a webhook and asynchronous, and shares no interface with it, so no second production adapter can exist. |
| `vaultFolder` | The container supplies the filesystem adapter, and the Worker supplies none. Both targets build the GitHub adapter in the core through `Network`. |

## The Worker builds its ports for each request

Keep no value derived from `env` in module scope. Cloudflare may reuse an isolate when only a binding, a variable or a secret changes, and such a value can outlive that change. [Decisions and evidence](decisions-and-evidence.md), Worker: ports and app built for each request, holds Cloudflare's statement, the stale-value run, the cost rule and the measured cost.

## Why Hono

Hono runs on Node and on Workers with the same app object, and the container target runs plain Node, so it needs no Next.js. Nitro v3 is rejected for now: it is a release candidate (npm `latest` tag `3.0.261103-rc`, 2026-11-21), its database layer has no `batch`, it has no job queue on Node, and the deploy button's handling of its generated Wrangler config is undocumented. Hono 5 is at its first release candidate (`5.0.0-rc.1` under the npm tag `next`, 2026-11-21), and the app moves to it once it is stable.

## Container image

### Base image

The image is Debian-based and not built by Nix, because the owner's AI CLIs come with their vendors' installers, which expect an ordinary Linux root. It adds two packages:

- `ca-certificates`, which `node:slim` lacks. Codex reached no TLS host without it.
- `curl`, which the grok installer needs.

Podman 6.1.4 asks the registry for the base image's manifest on every build, even when the local store holds the pinned digest: `podman --log-level=debug build` logs `Enforcing pull policy to "newer"`. The build then waits on Docker Hub, which refuses the request once the anonymous limit of 100 pulls an hour is spent. So the image build tasks pass `--pull=never` when the store holds every pinned `FROM` image.

The `Containerfile` uses `COPY --parents`, which needs Dockerfile syntax 1.20 or later in a Docker Buildx build ([Dockerfile reference, COPY](https://docs.docker.com/reference/dockerfile/#copy---parents)). It names no `# syntax=` line, because that line makes each Buildx build pull the frontend image. An older BuildKit therefore stops at the first `COPY --parents`.

### pnpm

- Corepack in the devenv shell checks the `packageManager` hash when it downloads pnpm, but it does not check a copy that is already in its cache.
- `node:26-slim` ships no Corepack, because Node 25 and later do not bundle it ([Corepack](https://github.com/nodejs/corepack#readme)). So the image build checks the pnpm tarball against the hash itself.
- The hash covers the pnpm wrapper tarball only. The native binary comes from the `@pnpm/exe.<platform>` package that npm installs next to it, and the hash in `packageManager` does not pin it. npm checks that package against the registry's integrity.

### Production install

The mounted `pnpm` is the native binary that the pnpm package's install script places when npm installs it in `base`. The mount therefore needs npm's global package folder and npm's install scripts left on in `base`, and the build stops with `not found` when either changes.

The Fontsource packages are development dependencies, because Vite copies the font files into the web assets and the server reads none of them.

### The data volume

One volume at `/data` holds the database, the files, and each CLI's install folder and login. The `node` user owns the volume, so an operator installs a CLI without root. `/app/.data` is a link to `/data`, so an empty `DATA_DIR` still lands in the volume.

Operators install Claude Code with its npm package, which installs the same native binary, because Anthropic's native installer would need its own folders in the volume ([setup](https://code.claude.com/docs/en/setup)).

### AI CLIs

The image ships no AI CLI, for two reasons. Claude Code has no open licence (npm lists "SEE LICENSE IN README.md"), and the CLIs update faster than the image.

### Keep-alive timeout

The container advertises a keep-alive timeout of 65 seconds, because Node's 5-second default reset a save batch: in two CI traces the reset came 5.984 to 5.991 seconds after the document requests, and a local save that reached Node directly failed the same way. Playwright's request agent does not retire a socket from the advertised timeout, so the smoke run stays clear of this race while its sockets idle for less than 66 seconds. Sources: [Node's keep-alive default change](https://github.com/nodejs/node/commit/9f7526984084b7f6d694653eee047cd5b8836ae9) and [Playwright's request agent](https://github.com/microsoft/playwright/issues/42698).

### Unread request bodies

The Node entry reads and discards an unread request body itself, because `@hono/node-server`'s own cleanup stops after 500 ms and closes the socket. That resets a client whose next request is already on the socket. A client that sends the body too slowly gets Node's own 408 when `server.requestTimeout` runs out, 300000 ms by default on Node 26 (`node -p "http.createServer().requestTimeout"`).

## Cloudflare deploy button

### What the button does

Cloudflare supports deploy buttons for Workers in public repositories on github.com and gitlab.com. The button copies the repository into the deployer's own GitHub account, "where they can continue development after deploying", and writes the provisioned resource ids into that copy's Worker configuration ([Deploy buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/)).

### Secrets and variables

- The button reads the secret descriptions from the `release` branch, so a changed description appears after the next release ([Cloudflare support for variables and secrets](https://developers.cloudflare.com/changelog/post/2025-07-01-workers-deploy-button-supports-environment-variables-and-secrets/)).
- The Worker configuration does not hold `THREADSIFT_PUBLIC_ORIGIN`, because the origin differs for each deployment and an absent value means no public origin. With the value set, the Worker answers 403 to a request on any other host for the API, `/share`, `/mcp` and page addresses that name no file. The static files of the web app still load, because `run_worker_first` in the Worker configuration lists only `/api/*`, `/share` and `/mcp`. Without the value the Worker answers on every host.

### The CLI deploy

- `pnpm run deploy` creates a missing D1 database itself, because D1 must exist before Wrangler can apply migrations, and provisioning during the Worker deploy happens too late.
- It accepts a JSON secrets file only, because Wrangler's JSON path applies no environment override or expansion.
- `--dry-run` needs both secrets in the file, because an offline check cannot verify secrets that the Worker already holds.

### Workers Paid

The Worker needs the Workers Paid plan ($5 a month). Two measurements support this:

- Extracting one 362 KB article page with Defuddle took 236 ms on local workerd (2026-11-04). The free plan allows 10 ms of CPU for each request ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
- On the free plan, Cloudflare refuses the upload of the committed configuration, because it sets `limits.cpu_ms` (error 100328, 2026-11-17). A copy deployed there without that line fetched one article and digested it after one canceled Digest invocation and a retry about 15 minutes later. After 8 Pastes within 4 seconds, 4 of its 24 Queue invocations ended `exceededCpu` (Workers telemetry query API, view `invocations`, field `$workers.outcome`). 7.9 minutes after the first Paste, 4 of the 8 Items were still not fetched, not counting a GitHub repository Item that waited on its rate limit (2026-11-18).

### Updates

- The config updater keeps the order of its command-line arguments, so older copies can call it: copy config, release config, pull request body.
- The update workflow needs a fine-grained token that the deployer adds as `UPDATE_TOKEN`, because Actions' own `GITHUB_TOKEN` may not change files under the workflows folder.
- The update pull request shows copy-only edits as removals or reversions, and merging drops them.

### Live run on 2026-11-19

The owner ran the whole path on Workers Paid: the form, a private copy, owner setup, an article Paste that reached `ready`, and an update pull request that deployed after the merge. [Open items and unverified claims](open-items-and-unverified-claims.md) lists what the run did not prove.

- The deploy form shows no plan notice, with or without `paid=true`, so the README states the Workers Paid requirement beside the button ([Cloudflare's 2020 announcement](https://blog.cloudflare.com/introducing-deploy-buttons/) describes a badge that the button did not return).
- An expired GitHub authorization needs the app uninstalled and reinstalled ([fix](../guides/self-hosting.md#fix-an-expired-github-authorization)).
- The update pull request's preview build failed, so the guide turns preview builds off ([Cloudflare's Workers Builds announcement](https://developers.cloudflare.com/changelog/post/2025-04-08-deploy-to-cloudflare-button/)).
