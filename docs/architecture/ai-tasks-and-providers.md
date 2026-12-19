# AI tasks and Providers

A number on this page with no source named is our choice, not a measurement.

## Providers and executors

There is no silent fallback to another Provider, because the owner picks one.

## The task row

- **Delete.** `ai_tasks.item_id` is `ON DELETE CASCADE`. `inputs` holds up to 14,000 bytes of the Item's text, so `SET NULL` would leave that text behind after the Item is gone. `NO ACTION` would make every delete of an Item list its tasks first. A task of a Topic overview or of a weekly model run has no Item and stays ([Deleting an Item](data-model-outline.md#deleting-an-item)).
- **A withdrawn X post.** When the Daily check removes an Item's Digest, the same batch blanks that Item's entry in the `inputs` of every task that was sent the Digest (`sentTextCleared`). The entry keeps its `id` and loses the title, the Summary and the Key points. The statement finds an entry by its shape, an object that holds the Item's `id` and a `summary`, because the tasks that hold one name no Item or another one: a Topic overview, a weekly disagreement check and the Related pick of another Item. A new kind of task that sends an Item's Digest must send it as such an object, or the withdrawal leaves its copy. The statement skips `inputs` that are not one JSON value. Every Digest task is one of those. It was sent its own Item's text and no other Item's Digest, and the withdrawal deletes it with the Item's other tasks. The answer in `result` stays as stored. It holds the agent's words about the Items it was sent, such as an overview or the reason of a pick, and never the post text, which only the Item's own tasks were sent ([What a withdrawn post removes](decisions-and-evidence.md#the-daily-check-of-stored-x-posts)).
- **Start.** A task whose insert committed before the owner changed the settings runs to its end on the Provider it loaded. The row is inserted before the Provider is called, so a row alone does not show that a request was sent or paid for. A CLI Provider can refuse after the insert and before any request: the wait for a CLI slot can be cancelled, and the check of the tools Codex loads can fail or be interrupted before the model command starts. Those refusals carry `undispatched`. Every other refusal, an HTTP error or a timeout of a request included, counts as sent.

## Settings and secrets

- The executors return a refusal category and an HTTP status, never an SDK error object, because those objects can contain credentials.
- A typed Save and OpenRouter Connect answer 409 `settings-changed` when the settings revision moved since the page loaded. Without that check, a Save that keeps the stored key could write back a key that a Connect replaced.

## Model lists

These vendor facts shape `listModels`. The code does not record them.

- **Anthropic.** The Effort list comes from `capabilities.effort`, not `capabilities.thinking`, because the [Effort](https://platform.claude.com/docs/en/build-with-claude/effort) page recommends effort where adaptive thinking is available.
- **OpenAI.** The answer of `GET /v1/models` has no field that tells a chat model from another ([List models](https://developers.openai.com/api/reference/resources/models/methods/list)). `NOT_CHAT_PARTS` is therefore a heuristic, and a new kind of model shows in the list until a part names it. The [Reasoning](https://developers.openai.com/api/docs/guides/reasoning) page gives no levels per model, so OpenAI shows no Effort.
- **xAI.** `GET /v1/language-models` lists only language models ([Models](https://docs.x.ai/developers/rest-api-reference/inference/models)). A reasoning variant is its own id, such as `grok-5-fast-reasoning`. The levels come from `capabilities.reasoning_effort`, `none` included, and `default_reasoning_effort` is not read.
- **OpenAI-compatible.** `GET {baseUrl}/models` is the OpenAI convention that Ollama follows ([OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility)). No standard field reports levels, so such a Provider shows no Effort.
- **OpenRouter.** The API reference marks the models route as authenticated, but a request without a key answers 200 ([Get models](https://openrouter.ai/docs/api/api-reference/models/get-models)). `reasoning.supported_efforts` lists the levels highest first, and a model with `reasoning.mandatory` rejects `none` ([Reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), Discovering per-model reasoning options).
- **Workers AI.** `WORKERS_AI_MODELS` copies the models of Cloudflare's [JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/) page, because no answer field reports JSON Mode support. The binding's `models()` is never called, because [the spending rule](../../AGENTS.md#spending) forbids Workers AI calls from checks and no local run reaches the binding. When Cloudflare changes that page, edit the list.
- **Claude Code.** It has no command that lists models, and [Model configuration](https://code.claude.com/docs/en/model-config) names no id for the recommended model. When that page adds an alias, edit `ALIASES`. A level a model does not support runs as the highest level it supports at or below it. Opus 4.6 and Sonnet 4.6 have no `xhigh`.
- **Size.** The 4 MiB cap (`MODEL_LIST_BYTES`) leaves room for OpenRouter's filtered list, which was 793,931 bytes on 2026-11-27: `curl -s 'https://openrouter.ai/api/v1/models?supported_parameters=structured_outputs' -o /dev/null -w '%{size_download}'`.

## OpenRouter Connect

- **Start.** Start checks `Origin`, `Sec-Fetch-Site: same-origin` and the request host itself, because Hono's `csrf` middleware skips JSON bodies. An attempt expires after 10 minutes, the lifetime OpenRouter gives a code ([OpenRouter docs](https://openrouter.ai/docs/use-cases/oauth-pkce)).
- **Callback.** The callback answers 405 to every method but `GET`, because a `HEAD` must not complete an attempt.
- **Exchange.** A status other than 400 or 403 from the code exchange means OpenRouter may have made a key, so the notice is `possible-orphan`.
- **Activation wait.** A new key can answer 401 for some seconds (see AI providers in [Decisions and evidence](decisions-and-evidence.md)). `retriesAi` treats a 401 as final, so the callback polls `GET https://openrouter.ai/api/v1/key` until the key works. That endpoint spends no credits.
- **A navigation that never commits.** A 204 answer and a network abort fire no event that ends the navigation. `navigateerror` exists only in the Navigation API, which is not yet Baseline Widely available ([Decisions and evidence](decisions-and-evidence.md#a-navigation-that-never-commits)). The form therefore returns to idle after `LEAVE_WAIT_MS`. Its 2 s is a guess at how long a navigation takes to commit.
- **Price limit.** OpenRouter documents no `max_price` limit for cache or reasoning prices, so `THREADSIFT_OPENROUTER_MAX_PRICE_ZERO` does not replace a key-level guardrail ([provider selection](https://openrouter.ai/docs/guides/routing/provider-selection#max-price)).

## The HTTP executor

- xAI runs on the Responses API, because the xAI package has no Chat factory ([AI SDK provider pages](https://ai-sdk.dev/providers/ai-sdk-providers/openai)).
- **Effort.** Anthropic takes `output_config.effort` ([Effort](https://platform.claude.com/docs/en/build-with-claude/effort)). xAI takes `reasoning.effort` on the Responses API ([Reasoning](https://docs.x.ai/developers/model-capabilities/text/reasoning)). OpenRouter takes `reasoning.effort` ([Reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)). The OpenAI-compatible adapter passes the OpenRouter `reasoning` object through unchecked, so the OpenRouter list keeps every level the Provider reports.
- The Worker imports the HTTP executor inside the call, so an isolate that serves other routes does not initialize either SDK package.

## Refusal mapping

- xAI answers a wrong key with HTTP 400 and a message that holds `Incorrect API key provided`. Anthropic (`authentication_error`) and OpenAI (`invalid_api_key`) answer 401.
- `declined` and `cut-off` are deterministic for the same model and input, so `retriesAi` does not retry them.
- `no-json` is retried only with no HTTP status or a 2xx status, because a model can return valid JSON on the next call.
- **`Retry-After`.** The HTTP executor keeps the time an error answer's `Retry-After` names, in either form of [RFC 9110, section 10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3). An ordinary job that retries the refusal waits until that time when it is later than the job's normal delay, and a job with no delay left counts 120 s as its normal delay (`retryAfterDue`). The request leaves a failed AI task. The job waits at most 24 hours (`RETRY_AFTER_MAX_MS`) without spending an attempt, because the Provider asked for a later call. The wait holds also when the Item's input changed while the request was out, because the next attempt reads the current input. A caller-sent Digest ends the wait of its Digest job once the Item can publish it, because publishing it calls no Provider. The publish that stores the fetched text wakes the job, and a refusal written after that publish leaves the job due at once (`CALLER_DIGEST_READY`). While the Digest's fetch is still open, the refusal keeps the Provider's time, because a fetch that fails drops the Digest and the next attempt then needs the Provider. A malformed or past value, or one no later than the normal delay, leaves the ordinary retry, so a Provider that keeps answering with a short `Retry-After` still ends the job after its 3 attempts. A Provider that keeps asking for a longer wait keeps the job waiting without end, with one request and one `ai_tasks` row per wait. A single-request pick stays final ([When it starts](../wiki.md#when-it-starts)). The CLI executors, the Workers AI binding and the Grok Bot pass on no `Retry-After`.
- Each vendor's wording of an effort 400, the `declined` and `cut-off` classifications and each vendor's request shape are unverified ([Open items and unverified claims](open-items-and-unverified-claims.md)).

## Workers AI binding

- **Answer.** `response` is an object in JSON Mode and a string otherwise. The executor validates the result with the task's Zod schema, because the JSON Schema leaves out the Summary's two-line rule.
- **Missing usage.** When the binding gives neither a finish reason nor an output token count, an answer that ends inside a JSON string, object or array counts as cut off. Nothing else shows why generation stopped.
- **Errors.** The binding throws `InferenceUpstreamError`. Its `name` reads `AiError`, and its message starts with the internal code, as in `5007: No such model ...`.
- **Daily allocation.** Code `3036` means the daily allocation is used up.
- **`unreachable` is not always the binding.** Several places close an AI task as `unreachable`, each with its own log line. Read the cause from the log line that is present, and never from the absence of another.
- **Where a real call runs.** Only a deployed Worker calls the binding. Wrangler's remote session needs a token with a Workers Scripts permission, which would let a pull request's job write the account's Workers, so no local or CI run uses the binding. Under `wrangler dev --local`, `env.AI.run` throws `Binding AI needs to be run remotely`.

## CLI executors

- **Concurrency.** At most 2 CLI tasks run at once on an Instance, across both CLIs (`CAPACITY.cliTasks`), because a plan is one person's quota.
- **Sign-in state.** The sign-in probe is a local hint. A rejected token or an invented `auth.json` still reads as signed in, and only Verify proves that a model request works. `codex login status` exits 1 both when signed out and when `config.toml` is unreadable, so only exit 1 with `Not logged in` on stderr counts as signed out.
- **Shutdown.** The HTTP drain and the job loop's stop wait are 9 seconds each, so both fit the 10-second default of `podman stop`.

### CLI executor (Claude Code)

- **Flags it avoids.** `--bare` reads no OAuth login ([CLI reference](https://code.claude.com/docs/en/cli-reference)). `--disallowed-tools "*"` would also deny Claude Code's own `StructuredOutput` tool, through which `--json-schema` returns its answer. `--tools ""` already removes every built-in tool.
- **Schema dialect.** `--json-schema` validates with draft-07, and Zod's default draft 2020-12 output fails, so the executor asks Zod for `draft-7`.
- **Environment.** The reduced environment limits what the model-facing run sees. It does not sandbox the binary from files the `node` user can read.

### CLI executor (Codex)

- **Tools off.** Codex has no switch that turns every tool off, so the executor edits the model catalog it points `model_catalog_json` at. Leaving any of `tool_mode`, `apply_patch_tool_type`, `shell_type` or `experimental_supported_tools` at its stock value brings tools back. `functions.request_user_input` stays, because no catalog field removes it. A model that the edited catalog does not list would get the default shell, so the executor refuses it before it starts a process.
- **Check of the tools Codex loads at run time.** Codex still loads `/etc/codex/config.toml`, `/etc/codex/requirements.toml`, the legacy `/etc/codex/managed_config.toml`, `/etc/codex/skills` and cloud-managed requirements, and a managed `model_catalog_json` replaces ours. So each task first runs `codex debug prompt-input` with the task's arguments. `prompt-input` also reads `$CODEX_HOME/config.toml`, which `exec` skips, so the check is stricter than `exec`. The check and `exec` are two processes, so a file that changes between them is not seen.
- **Codex home.** Codex reads `AGENTS.md` and `skills/` in its home even with `--ignore-user-config` and `--ignore-rules`. A stock `codex debug prompt-input` on a fresh home creates `skills/.system`, so the app must reserve those names before Codex first runs. That is why the [Provider guide](../guides/providers.md) orders the setup as install, restart, sign in.
- **Model when the app names none.** Settings shows no model name for "CLI defaults", because the default changes with the Codex version. On 2026-12-19, codex-cli 0.179.0 signed in with a ChatGPT account ran one turn of `codex exec --json --skip-git-repo-check --ignore-user-config --sandbox read-only -c model_catalog_json=<file> 'Reply with OK.'`, where `<file>` held the output of `codex debug models --bundled`, and its session file recorded `"model":"gpt-6.3-astra"`, the first entry of that catalog.
- **Login policy.** OpenAI's [CI guide](https://learn.chatgpt.com/docs/auth/ci-cd-auth) allows a ChatGPT-managed `auth.json` only on trusted private infrastructure, with one file per runner, and recommends an API key for automation. The Codex row is therefore for the owner's own home server with one login per Instance, and an API Provider is the better choice for an Import.

## Grok Bot

### The Provider choice

- **Choosing.** The one row of `settings` holds the chosen Provider, `grok-bot` included, so its triggers count `ai_settings_revision` for a choice of Grok Bot like any other save. Choosing Grok Bot replaces the saved model Provider with a row that holds only the Provider, because keeping the model Provider's key would need a second saved connection beside the choice. Choosing a keyed model Provider again therefore asks for its key. `grok_bot_settings` holds the connection only, an address and a key, because the X reader and the release wake use it too. Remove is refused while Grok Bot is the Provider.
- **Verify.** Verify holds the request while the bot answers. The Worker can hold it, because wall time has no limit for an HTTP request while the client stays connected ([Workers limits, Duration](https://developers.cloudflare.com/workers/platform/limits/)).

### The send and the states

- **The send.** The webhook body carries no library text, no instructions and no address to call back, so a fetched page cannot send the callback credential elsewhere. Delivery is at-least-once, so a retried send after a lost answer can wake the routine twice, and the first run's callback then finds a failed task (409).
- **A replaced bot.** A Save that changes the address or the key, and Remove, fail every running task as `abandoned` and make the jobs that wait for them due, the X link tasks and the release wake included. A task's callback credential is otherwise valid until its deadline, so the party at the old address could still read the task and answer it. A Save that changes neither leaves the tasks running.
- **A reported error.** The bot's error report arrives in a request that holds no claim on the job, and the attempt count belongs to the claim. So a task of a job stays `reported` until the job's next claim counts the attempt and closes it `failed`. A task with no job, Verify's or the release wake's, closes `failed` with the report, because no claim would come to close it.
- **A task with no job.** Verify's task and the release wake close `done` when a valid answer arrives. No job applies their result: Verify reads it while its request waits, and the wake only has to make the bot run. An answered task left `running` would end as `timeout` a day after its deadline.
- **The release wake.** The wake is the verification Digest task, because the webhook is the Instance's only way to make the bot run, and the bot reports its release after it answers one ([Self-update](extension-and-threadsift-bot.md#self-update)). It costs the bot one run for each release an Instance expects. `threadsift_bot.expected_release` keeps the newest release any build of the Instance expected, so a build that expects an older one, after a rollback or as the previous Worker during a deploy, sends no wake.
- **One task per call.** Sending several tasks in one webhook call is not built, because it would change the task lifecycle that every kind shares. The bot of the live Worker used about 0.77 M tokens per task (estimate: 94 M tokens over 122 tasks, chat turns included).
- **Guards per kind.** Only model executors run the Digest's catalog check. On the bot a refusal would send the task again and cost another bot run, so a Digest that names a new spelling adds a near-duplicate, and the weekly check can suggest merging the pair.
- **Schema dialect.** The `schema` in the payload is JSON Schema 2020-12. Which dialect the bot accepts is unverified.
- **The address.** The saved webhook address must be public `https` with no credentials, query or fragment (`allowedAiUrl(address, true)`), even on the container, whose own AI rule accepts `http` and private hosts. Both targets refuse a literal private address and a name under `.localhost` before a POST (`assertPublicHost`), because Node skips `lookup` for a literal address. Both adapters send `Accept-Encoding: identity`; what a deployed Worker puts on the wire for it is unconfirmed.
- **Limits of the Worker.** The Worker cannot check the address a public name resolves to, because Cloudflare resolves it, so a name that points to a private address is checked on the container only. For a site proxied by Cloudflare, a port the proxy does not support is ignored, so `https://host:12345/` would reach port 443. A Workers subrequest can only go to a URL, not to an IP address. These stay limits of the Worker target, because only the owner sets the address.
- **A wrong routine id.** A wrong key and a routine id that does not exist both answer 401, so a wrong id shows `wrong-key`. `not-found` and a 403 were not seen.
- **Deadline and caps.** A Grok Bot task gets one hour, because the bot wakes in seconds to tens of seconds by its own estimate. xAI limits webhook runs to 200 per hour for one routine and 300 per hour across the owner's routines ([Skills and routines](https://docs.x.ai/grok-bot/skills-routines-and-automations), read 2026-11-18).

## The task kinds

### When a Digest opens

- **After a fetch.** A fetch opens no Digest when three things hold. It stores the same post text, and the same comment ids, parents, kinds, bodies, eligibility and linked address, as the thread the Item's Digest covers. The Item has a Digest that has not failed and covers the generation the fetch compared with. No caller Digest waits. The post text comparison reads the route of each of the Item's own stored images, written as a Markdown image, without the job and attempt that name it. A Digest of an older generation summarises older text, so it never counts here, even when the Item shows no failure and no Digest job is open. Without the rule, an agent token with the `add` scope bills the Provider on every Paste of a known link, because a known link counts against no Daily budget. The title and the catalog are not compared. A Paste that sends its own thread always opens one. A Provider change therefore does not digest a refreshed Item again. A fetch that finds the same text, thread and repository description stores no new generation. It writes the refreshed scores and posted dates into the stored thread copy, which keeps its Kept comments, so the Digest still covers what the Reader shows. The Digest comparison does not read the repository description, so a fetch that finds only another description stores a new generation and moves the stored Digest to it. The move waits while a Digest job is open for the Item, because that job digests the new generation. A refresh that finds no Provider leaves the failure note of a current Digest unset. A page whose text changes on every fetch still costs one Digest per refresh, which only revoking the token stops.
- **Try again.** `POST /api/items/{id}/digest` queues a Digest only when the Item has none or its last Digest failed, because the `digest` scope would otherwise bill the Provider on every call. The web app offers the button only for a failed Digest.

### Measured Digest input budget

The input takes eligible comments one depth at a time, starting with top-level comments. Within a depth, higher Reddit scores or X like counts come first. Thread order breaks ties. The first pass reserves room for comments. Once the post text has its share, selection starts again at the top so a short reply cannot displace a longer top-level comment that now fits. A long exchange under the first comment can otherwise use the whole budget before the next branch gets a turn.

The Digest records how many comments reached the agent. A caller-sent Digest and an older Digest without that count give no evidence of how many comments the agent read. The Reader leaves the count out in both cases.

- **Output allowance.** The allowance grows with the bytes of the submitted id array, up to 8,192, because a full selection of long ids can need more than a fixed 2,048.
- **Why 14,000 and 8,192.** The limits fit `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, whose documented context is 24,000 tokens, under the upper bound of one token per byte. The whole prompt is at most 15,749 bytes (14,000 input, 1,044 instructions, 705 schema), and 15,749 + 8,192 = 23,941. Without the output cap, the densest input (201 ids of 32 characters with one-character bodies and an empty catalog) would reach 24,787. The cap costs no real selection, because the densest measured case used about 22 output tokens for each id, so 200 ids need about 4,400. Other models need their own measurement, and a Provider whose completion limit is under 8,192 would refuse a large allowance with its own error (unverified). Measure again when the prompt, the schema or the budget changes.
- **Weekly Tag run.** A valid answer of 20 merges with 6-digit ids and 160-character reasons is about 4,050 bytes of JSON, under `AI_LIST_OUTPUT_TOKENS` at one token per byte. On 2026-11-11, five Tag inputs filled to within 14,000 bytes (plain English, escape-heavy, CJK, emoji and Turkish) held at most 13,862 bytes. With the instructions (1,004 bytes), the schema (557 bytes) and the allowance, they came to at most 19,519 tokens at one token per byte. The Tag instructions were still 1,004 bytes on 2026-12-08.
- **Weekly Topic run.** A full answer of 20 merges with 160 CJK characters in each reason is 10,452 bytes, so it can pass the allowance. The token count of CJK text is not measured.
- **Weekly disagreement run, input.** Five inputs (plain English, escape-heavy, CJK, emoji and Turkish), filled to within 14,000 bytes (12,806 to 13,838 bytes of input, 1,098 of instructions, 559 of schema), came to at most 19,591 tokens with the allowance at one token per byte. Claude Code (`claude-sonnet-5-5`, run on 2026-11-12) counted 6,490 to 12,121 input tokens for them and 55 output tokens each, because the inputs repeat one text and the model found no pair. That holds for Claude Code only and includes its own system prompt.
- **Weekly disagreement run, output.** A valid answer of 10 pairs with 6-digit ids and 160-character ASCII reasons is 1,979 bytes of JSON, under the allowance at one token per byte. With 160 CJK characters in each reason the answer is 5,179 bytes, which would exceed it, and a cut-off answer is a refusal that is not retried. The token count of CJK text is not measured.

### The `topic_overview` task

- **Result.** The result schema refuses a line with brackets, braces, quotation marks, a line break, a control character or a lone surrogate, because a model once returned one free-text string with its own `JSON_OUTPUT{` fragment inside it.
- **One request per Topic.** A Topic has at most one open `topic_overview` job. Two Items of one Topic that publish together would otherwise send the Provider two identical overview requests at once. The job's continuation covers the Items that arrived while it ran. With Grok Bot as the Provider, each `topic_overview` task is a full bot run of minutes, and the one job also keeps a Topic to one task at the bot, because every close of the job ends its running tasks.

#### Continuation

- **Cost.** Covering N moved Items with valid Digests takes at least ceil(N / 40) successful model calls. A failed run does not continue, and a Provider removed mid-chain stops it, so the calls attempted, the calls that succeeded and whether coverage completed are three different numbers. A refused run writes the failure marker. A run that gives up writes it only while the stored page leaves an Item out ([The library wiki](../wiki.md#the-overview-runs-state)).
