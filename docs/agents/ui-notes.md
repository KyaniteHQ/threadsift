# UI notes

Read this page when the owner says "take my UI notes" or "watch mode". A UI note is a comment that the owner wrote on an element or an area of a running copy of the app. The `ui-notes` MCP server of `.mcp.json` and `.codex/config.toml` is `agentation-mcp server`. It serves the notes over HTTP on port 4747 when no other process does, and its `agentation_*` tools read them from the SQLite store ([UI notes](../architecture/development-environment.md#ui-notes)). Codex runs its tools without asking, because `.codex/config.toml` sets `default_tools_approval_mode = "approve"` for `ui-notes`, and `codex exec` cancels every tool call without it.

When the `agentation_*` tools are missing, the MCP server did not start, for example after a branch switch without `pnpm install`. Run `pnpm install` and report the MCP start error in the reply.

## Take my UI notes

1. List the sessions with `agentation_list_sessions` and read each one with `agentation_get_session`. Take every note whose status is `pending` or `acknowledged`. Do not use `agentation_get_all_pending`, because it returns `pending` notes only, and a note that an earlier run acknowledged and did not finish would be lost. Do not use `agentation_watch_annotations`, because it blocks.
2. Work the notes as [Work a batch](#work-a-batch) says.
3. End the reply with one line for each note: the comment, the outcome, and the PR link or the reason. The toolbar removes the marker of a resolved or dismissed note, so the reply is where the owner reads the outcome.

## Watch mode

When the owner says "watch mode" or asks you to watch his UI notes, call `agentation_watch_annotations` in a loop until the owner says stop or a watch times out with nothing new. Work each batch it returns as [Work a batch](#work-a-batch) says, say one line for each note in the chat, and watch again.

## Work a batch

1. Read each note as a request about one screen. Its `url`, `element`, `elementPath` and `sourceFile` say where, and its `comment` says what. The sample Item the owner had open is an example, not the subject. The store is shared by every project on the machine that runs `agentation-mcp`, so leave a note about another project's page alone.
2. Group the notes on the same screen into one change. Call `agentation_acknowledge` for each note you take on, and for no other.
3. When a note is unclear, for example it holds no change you can act on, ask with `agentation_reply` and leave the note `acknowledged`.
4. Run each change through the `implementer` agent and the Review of [Changing code](changing-code.md#review). A change that touches a screen gets the screenshots of every theme that Review asks for.
5. Close each note by its outcome. Call `agentation_resolve` with the PR URL as `summary` when the change is done. Call `agentation_dismiss` with the reason when the note conflicts with [the product brief](../../PRODUCT.md), [the design brief](../../DESIGN.md) or [the roadmap](../../roadmap.md). Leave a note you could not finish `acknowledged`.
