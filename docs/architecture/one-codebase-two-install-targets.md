# One codebase, two install targets

## Ports

- A port exists only when two production adapters need it. The exceptions are `crypto`, because the core may not import `node:` modules and Web Crypto has no synchronous hash or constant-time comparison, and the capabilities only one target has: `fetchers` and `ai.cli`, lists that are empty on the Worker, because a Worker starts no child process; `vaultFolder`, which only the container has; and `ai.binding`, the Workers AI binding, which only the Worker has.
- Both targets have Web Crypto, so the core takes random values, AES and asynchronous hashes from the global `crypto`. The `SyncCrypto` port holds only what is missing there.
- An adapter of the Vault mirror needs only `VaultTarget` and `VaultFileConflict` of the kernel, and two front doors of `vault`: `VaultFailure` and the folder layout.
- Ports reach routes through `createApp(ports)`, never through `c.env`, which differs on each target.
- Keep no value derived from `env` in module scope of the Worker ([why](decisions-and-evidence.md#worker-ports-and-app-built-for-each-request)).

## Container image

- The image is Debian-based, because the vendors' AI CLIs expect an ordinary Linux. It ships none of them: Claude Code has no open licence, and the CLIs update faster than the image.
- Add no `# syntax=` line to the `Containerfile`, because it makes each Buildx build pull the frontend image.
- Keep-alive is 65 seconds, because Node's default of 5 resets a batch of saves.
- The Node entry reads an unread request body to its end itself. The server library gives up after 500 ms and closes a socket the client may already use again.

## Cloudflare deploy

- The button installs the `release` branch, so a change reaches new installs after `release` moves.
- The button's page asks for the names in `.dev.vars.example`, although Cloudflare's docs say it asks a `cf` repository for no secret (seen 2026-12-25). Keep that file, or the page stops asking.
- `pnpm run deploy` creates the D1 database before it applies migrations, because provisioning during the Worker deploy comes too late.

### Workers Paid

The Worker needs the paid plan. The free plan's 10 ms of CPU cannot extract an article, and it refuses a configuration with `limits.cpu_ms`.
