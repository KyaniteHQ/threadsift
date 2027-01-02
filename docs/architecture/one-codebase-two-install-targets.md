# One codebase, two install targets

## Ports

- A port exists only when two production adapters need it. The exceptions are `crypto`, because the core may not import `node:` modules and Web Crypto has no synchronous hash or constant-time comparison, and the capabilities only one target has: `fetchers` and `ai.cli`, lists that are empty on the Worker, and `ai.pictures`, which is null there, because a Worker starts no child process.
- Both targets have Web Crypto, so the core takes random values, AES and asynchronous hashes from the global `crypto`. The `SyncCrypto` port holds only what is missing there.
- Ports reach routes through `createApp(ports)`, never through `c.env`, which differs on each target.
- Keep no value derived from `env` in module scope of the Worker ([why](decisions-and-evidence.md#worker-ports-and-app-built-for-each-request)).

## What the core expects of an adapter

`src/core/kernel/ports.ts` holds the types. These promises are not in the types, and the core depends on them:

- `db`: a batch commits all of its statements or none, and runs them in the given order. An error does not prove that nothing was written, because the answer of a finished batch can be lost.
- `files`: `put` replaces a whole file, so a reader never sees half of one. `get` answers null for a missing file, and `delete` accepts one. `list` returns keys in order. A page can hold fewer keys than asked for, also none, so only a null cursor ends the list.
- `jobs`: `enqueue` and `wake` only make a job run sooner. A message can arrive twice, late or never, and the `jobs` row decides whether the job runs. An adapter must also deliver due rows by itself: the container's loop looks for them on a timer, and the cron tick of the Worker sends them again.
- `network`: `get` and `post` return a redirect and never follow it, because the core checks each hop. The container also refuses a host that resolves to a private address, and a Worker cannot look addresses up. A body arrives decoded, in pieces, and the core stops reading at its own limit.
- `pages`: an article that is too deep or has too many images gives `PageUnreadable`, and a read past its deadline `PageReadTimeout`. Any other error ends the attempt as a failure, and the job tries again. The container stops a read at its deadline. The Worker reads on the same thread and cannot stop one, so its `HTML_LIMITS` are lower.
- `ai`: each `cli` runner checks the answer against the schema of the task itself, and the core does not check it again.

## Container image

- The image is Debian-based, because the vendors' AI CLIs expect an ordinary Linux. It ships none of them: Claude Code has no open licence, and the CLIs update faster than the image.
- `sharp` shrinks a made picture, which Codex writes as a PNG of almost 3 MB. It adds 20 MB to the image; Debian's `webp` package would add 219 MB. Only the container loads it.
- The image holds the compiled code of the server's modules (`NODE_COMPILE_CACHE`), which takes about a quarter off a start. Its folder names the Node version and the user, so the build fills it as the user that runs the server. When the folder does not fit or cannot be written, Node compiles as before.
- Add no `# syntax=` line to the `Containerfile`, because it makes each Buildx build pull the frontend image.
- Keep-alive is 65 seconds, because Node's default of 5 resets a batch of saves.
- The Node entry reads an unread request body to its end itself. The server library gives up after 500 ms and closes a socket the client may already use again.

## Cloudflare deploy

- The button installs the `release` branch, so a change reaches new installs after `release` moves.
- The button's page asks for the names in `.dev.vars.example`, although Cloudflare's docs say it asks a `cf` repository for no secret (seen 2026-12-25). Keep that file, or the page stops asking.
- `pnpm run deploy` creates the D1 database, the bucket and the Queue that it does not find, and applies no migration. The Worker applies them itself before it answers a server request, runs a job or sweeps (`migrate`). Only the live demo migrates before its deploy (`tools/live-deploy.sh`).

### Workers Paid

The Worker needs the paid plan. The free plan's 10 ms of CPU cannot extract an article, and it refuses a configuration with `limits.cpuMs`.
