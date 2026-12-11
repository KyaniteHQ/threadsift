# UI notes

Read this page when the owner says "take my UI notes" or "watch mode". A UI note is a comment that the owner wrote on an element or an area of a running copy of the app. The notes live in the SQLite store of the owner's launcher ([UI notes](../architecture/development-environment.md#ui-notes)), and the `ui-notes` MCP server of `.mcp.json` and `.codex/config.toml` reads them from the launcher's HTTP server on port 4747 (`agentation-mcp server --mcp-only`). Codex runs its tools without asking, because `.codex/config.toml` sets `default_tools_approval_mode = "approve"` for `ui-notes`, and `codex exec` cancels every tool call without it. The same file sets `tool_timeout_sec = 400`, because Codex ends a tool call after 60 seconds by default, and the longest watch is `timeoutSeconds` 300 plus `batchWindowSeconds` 60.

When the `agentation_*` tools answer with a connection error (`fetch failed` or `Cannot connect to HTTP server`), the launcher is not running. Stop and say so in the reply.

When the `agentation_*` tools are missing, run `curl -s http://127.0.0.1:4747/health`. When it answers, the launcher runs and the MCP server did not start, for example after a branch switch without `pnpm install`: run `pnpm install` and report the MCP start error in the reply. When it does not answer, the launcher is not running. Stop and say so in the reply.

## Take my UI notes

1. List the sessions with `agentation_list_sessions` and read each one with `agentation_get_session`. Take every note whose status is `pending` or `acknowledged`. Do not use `agentation_get_all_pending`, because it returns `pending` notes only, and a note that an earlier run acknowledged and did not finish would be lost. Do not use `agentation_watch_annotations`, because it blocks.
2. Work the notes as [Work a batch](#work-a-batch) says.
3. End the reply with one line for each note: the comment, the outcome, and the PR link or the reason. The toolbar removes the marker of a resolved or dismissed note, so the reply is where the owner reads the outcome.

## Watch mode

When the owner says "watch mode" or asks you to watch his UI notes, loop until the owner says stop:

1. List the sessions with `agentation_list_sessions`. The sessions of this project are the ones whose `url` is on the origin of the owner's link, the `UI notes:` line that the launcher printed. Each route has its own session, so list again before every watch to see the sessions of new routes.
2. Read each session of this project with `agentation_get_session` and work its `pending` notes first.
3. Call `agentation_watch_annotations` with the `sessionId` of the newest session of this project, `timeoutSeconds` 60 and `batchWindowSeconds` 10. Never call it without `sessionId`: it returns at once with a pending note of any project that shares the store, and the loop would spin.
4. When the result has `timeout: true`, nothing is new: go to step 1. A timeout never ends watch mode. Otherwise work the batch as [Work a batch](#work-a-batch) says, say one line for each note in the chat, and go to step 1.

## Work a batch

1. Read each note as a request about one screen. Its `url`, `element`, `elementPath` and `sourceFile` say where, and its `comment` says what. The sample Item the owner had open is an example, not the subject. The store is shared by every project on the machine that runs `agentation-mcp`, so leave a note about another project's page alone.
2. Group the notes on the same screen into one change. Call `agentation_acknowledge` for each note you take on, and for no other.
3. When a note is unclear, for example it holds no change you can act on, ask with `agentation_reply` and leave the note `acknowledged`.
4. Run each change through the `implementer` agent and the Review of [Changing code](changing-code.md#review). A change that touches a screen gets the screenshots of every theme that Review asks for.
5. Close each note by its outcome. Call `agentation_resolve` with the PR URL as `summary` when the change is done. Call `agentation_dismiss` with the reason when the note conflicts with [the product brief](../../PRODUCT.md), [the design brief](../../DESIGN.md) or [the roadmap](../../roadmap.md). Leave a note you could not finish `acknowledged`.
