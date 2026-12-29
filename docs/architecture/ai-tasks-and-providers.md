# AI tasks and Providers

## Providers and executors

- A failure never falls back to another Provider, because the owner chose where the text goes.
- An executor returns a category and a status, never an SDK error object, which can hold credentials.
- A Provider save opens a Digest job for every eligible Item, so it can start paid calls at once. Related Items get no backfill, because that spend needs the owner's approval.

## The task row

- No prompt is kept (owner's decision): `ai_tasks.inputs` is emptied when the wait ends. A new task kind that sends an Item's Digest sends it as an object with `id` and `summary`, or the Daily check's withdrawal misses that copy.
- A task about several Items keeps no answer once it ends, because a withdrawal of one Item could not find its words there. A new kind of that sort belongs in `ACROSS_ITEMS`, which drops only its answer, so its `context` holds ids and Digest ids, never the text of an Item. `ENDED_CONTEXT` drops the one text there, the stored overview in `current`.
- A task that sends several Items lists each in `context` with its id and `digest`. `readsItem` finds the open tasks by that, and a withdrawal ends them, so a late answer of the Grok Bot is refused.
- The insert of a task repeats the publish condition (`holds`, `promptCurrent`), so text that the Daily check removed is never sent afterwards.
- `ai-task-lifecycle.ts` holds every change of a task's `state`. Its `MOVES` table names the states that each event may start from, and the write itself checks them, so a late event changes nothing.
- A task row does not prove that a request was sent or billed.
## When a Digest opens

A fetch that finds the same text and thread opens no Digest, or a token with the `add` scope could bill the Provider with every Paste of a known link. For the same reason `POST /api/items/{id}/digest` works only while the Item has no good Digest.

## Input budget

`AI_INPUT_BYTES` and `MAX_OUTPUT_TOKENS` together fit the Workers AI model of 24,000 tokens at the worst case of one token a byte. Measure again when the prompt, the schema or either number changes.

## Workers AI

It runs only on a deployed Worker. No local or CI run may bind it remotely, because each call bills the owner. Its model list is copied by hand from Cloudflare's JSON Mode page.

## CLI executors

Every call reads other people's text, so the model must have no tools.

- Claude Code runs with `--tools ""`. Do not add `--bare`: it ignores the plan login.
- Codex has no such switch, so the executor edits its model catalog and checks the loaded tools before each run. Codex also reads `AGENTS.md` and `skills/` from its home, whatever its ignore flags say, so the app reserves both names before the first run.
- The Codex Provider is for the owner's own server, one login for each Instance, because OpenAI allows an account login only on trusted private infrastructure.

## Grok Bot

- The webhook body carries no library text, no instruction and no callback address, so a fetched page cannot send the callback credential elsewhere. The bot uses the address it already holds.
- Delivery is at least once, so the first valid answer wins.
- A changed address or key fails every running task, so the old party cannot answer it.
- xAI allows 200 webhook calls an hour for one routine.
