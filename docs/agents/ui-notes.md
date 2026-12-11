# UI notes

Read this page when the owner says "take my UI notes". A UI note is a comment that the owner wrote on an element or an area of a running copy of the app. The notes live in a note server that the owner's launcher runs ([UI notes](../architecture/development-environment.md#ui-notes)), and the `ui-notes` MCP server of `.mcp.json` and `.codex/config.toml` reads them. Codex runs its tools without asking, because `.codex/config.toml` sets `default_tools_approval_mode = "approve"` for `ui-notes`, and `codex exec` cancels every tool call without it.

When the `agentation_*` tools answer with a connection error, the launcher is not running. Stop and say so in the reply.

When the `agentation_*` tools are missing, run `curl -s http://127.0.0.1:4747/health`. When it answers, the launcher runs and the MCP server did not start, for example after a branch switch without `pnpm install`: run `pnpm install` and report the MCP start error in the reply. When it does not answer, the launcher is not running. Stop and say so in the reply.

1. List the sessions with `agentation_list_sessions` and read each one with `agentation_get_session`. Take every note whose status is `pending` or `acknowledged`. Do not use `agentation_get_all_pending`, because it returns `pending` notes only, and a note that an earlier run acknowledged and did not finish would be lost. Do not use `agentation_watch_annotations`, because it blocks.
2. Read each note as a request about one screen. Its `url`, `element`, `elementPath` and `sourceFile` say where, and its `comment` says what. The sample Item the owner had open is an example, not the subject.
3. Group the notes on the same screen into one change. Call `agentation_acknowledge` for each note you take on, and for no other.
4. Run each change through the `implementer` agent and the Review of [Changing code](changing-code.md#review). A change that touches a screen gets the screenshots of every theme that Review asks for.
5. Close each note by its outcome. Call `agentation_resolve` with the PR URL as `summary` when the change is done. Call `agentation_dismiss` with the reason when the note conflicts with [the product brief](../../PRODUCT.md), [the design brief](../../DESIGN.md) or [the roadmap](../../roadmap.md). Leave a note you could not finish `acknowledged`.
6. End the reply with one line for each note: the comment, the outcome, and the PR link or the reason. The toolbar removes the marker of a resolved or dismissed note, so the reply is where the owner reads the outcome.
