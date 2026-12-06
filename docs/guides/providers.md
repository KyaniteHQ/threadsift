# Set up a Provider

An API Provider needs only the fields Settings shows. Fill them in, press **Save**, then press **Verify**. Settings asks each API Provider for its models and offers them in **Model**; choose **Other…** to type a model the list does not hold. Workers AI and Claude Code offer a list that Threadsift keeps from the Provider's documentation, and Settings says so above it. Settings sends the API key you type only to the Base URL you typed it with, so type it again if the new address requires one. For an OpenAI-compatible URL such as Ollama that accepts requests without authentication, leave **API key** blank.

A Base URL takes no query part (`?…`) and no fragment (`#…`), and Settings refuses one. Azure OpenAI works without one: use `https://<resource>.openai.azure.com/openai/v1/`, which needs no `api-version` ([Azure OpenAI v1 API](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle)).

This guide covers the Providers that need more setup: Claude Code and Codex, which run as command-line tools inside the container, and Grok Bot. It also covers the grok CLI that fetches X posts, and the tool that compares Providers.

- [Choose a model and effort](#choose-a-model-and-effort)
- [Use Claude Code on the container](#use-claude-code-on-the-container)
- [Use Codex on the container](#use-codex-on-the-container)
- [Connect Grok Bot](#connect-grok-bot)
- [Use the grok CLI for X posts on the container](#use-the-grok-cli-for-x-posts-on-the-container)
- [Compare Providers](#compare-providers)

The container image ships no AI command-line tool. Everything you install or sign in to stays in its `/data` volume. In the commands below, replace `<container>` with the container's name, which is `threadsift` if you followed the README.

## Choose a model and effort

For Claude Code and Codex, use **Model and effort** in Settings to choose what runs. The saved choice applies to Verify and to every other AI task.

| Choice | What runs | Fields |
|---|---|---|
| Recommended | The pair named in Settings. It appears when the installed CLI supports the pair. | None |
| CLI defaults | The CLI's own model and effort, also after a CLI update. | None |
| Custom | The Model, the Effort, or both. | Model, Effort |

With Custom, a model alone uses the CLI's default effort, and an effort alone uses the recommended model. When there is no recommendation, Claude Code chooses its model and Codex uses the first visible model of its bundled catalog.

Under Custom, **Model** lists the models Threadsift knows for the CLI and **Effort** lists the levels of the chosen model. The first row of **Model** is the model that runs when you leave Model empty. When Threadsift names that model, the row says so, as in **Default (uses gpt-6.2-sol)**. The named model is the recommended model or, for Codex without a recommendation, the first model of its catalog. The row reads **CLI default** only when Claude Code starts with no model of its own choosing. **Model default** leaves the effort unset. Choose **Other…** to type another model name; Effort is then a text box, because Threadsift does not know that model's levels.

- Codex lists the visible models of its bundled catalog, with their display names and levels. Run `podman exec <container> codex debug models --bundled` to see them, with `supported_reasoning_levels` and `default_reasoning_level`.
- Claude Code has no command that lists models, so Threadsift offers the aliases `fable`, `opus`, `sonnet` and `haiku` from [Claude Code's model configuration](https://code.claude.com/docs/en/model-config), and the levels that `podman exec <container> claude --help` names for `--effort`, the same for every model. Settings says these names come from the documentation. That page lists fewer levels for some models, such as Opus 4.6 and Sonnet 4.6, which have no `xhigh`, and says Claude Code runs a level a model does not support as the highest level it supports at or below it. When `claude --help` cannot be run or read when the app starts, Effort is a text box.

### Effort for an API Provider

Anthropic, xAI and OpenRouter show an **Effort** list under **Model**, with **Model default** first, when the Provider's own model list reports levels for the chosen model. Threadsift offers exactly the levels the list reports. **Model default** sends no effort setting, so the Provider runs the model's own default.

| Provider | Where the model list reports levels | What an AI task sends |
|---|---|---|
| Anthropic | `capabilities.effort` of [List Models](https://platform.claude.com/docs/en/api/models/list) | `output_config.effort` of the Messages API ([Effort](https://platform.claude.com/docs/en/build-with-claude/effort)) |
| xAI | `capabilities.reasoning_effort` of [Models](https://docs.x.ai/developers/rest-api-reference/inference/models) | `reasoning.effort` of the Responses API ([Reasoning](https://docs.x.ai/developers/model-capabilities/text/reasoning)) |
| OpenRouter | `reasoning.supported_efforts` of [Get models](https://openrouter.ai/docs/api/api-reference/models/get-models) | `reasoning.effort` ([Reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)) |
| OpenAI, OpenAI-compatible URL | Not reported per model | Nothing. OpenAI documents `reasoning.effort` and says the supported values depend on the model ([Reasoning](https://developers.openai.com/api/docs/guides/reasoning)), but its list answers no levels. |

- A model whose list entry reports no levels shows no Effort list. Choosing another model, or typing a model name with **Other…**, clears a level the new model does not report.
- **Save** does not ask the Provider, so it accepts a level the Provider has stopped reporting. **Verify**, and the next AI task, show a refusal: **Verify** says so in one line, and a Digest that meets it fails with **Try again**. Press **Verify** after you save a level. To clear a refused level, type a model name in **Model** and save again, or choose **Model default** when the Effort list shows.
- A higher level can raise what the Provider bills. Anthropic ties effort to the tokens Claude spends ([Effort](https://platform.claude.com/docs/en/build-with-claude/effort)), xAI bills reasoning tokens as part of the consumption ([Reasoning](https://docs.x.ai/developers/model-capabilities/text/reasoning)), and OpenRouter charges reasoning tokens as output tokens and counts them against the output limit ([Reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)). On OpenRouter a long reasoning can leave no room for the answer, and the Digest then ends as `cut-off`.
- **none** and **Model default** differ. **none** is a level that xAI and OpenRouter report for some models, and it turns reasoning off. **Model default** sends no effort setting, so the Provider runs the model's own default, which can reason.
- **Connect** for OpenRouter saves the key and the Model, not the Effort. Choose the Effort and press **Save** after connecting.

## Use Claude Code on the container

1. Install Claude Code into the volume:

   ```sh
   podman exec -it <container> npm install --global @anthropic-ai/claude-code
   ```

2. Restart the Instance so it finds the tool:

   ```sh
   podman restart <container>
   ```

3. Sign in, in one of two ways. Log in and follow the prompts:

   ```sh
   podman exec -it <container> claude auth login
   ```

   Or get a token on any machine where Claude Code is signed in:

   ```sh
   claude setup-token
   ```

   Start the container with the token it prints in the `CLAUDE_CODE_OAUTH_TOKEN` environment variable. Keep `--env-file "$HOME/threadsift.env"` on the run command, because a container started without it has no secret key, and add `--env CLAUDE_CODE_OAUTH_TOKEN` beside it. Set the variable when the container starts. An export in a later `podman exec` shell does not reach the running app.

4. Open Settings, choose "Claude Code in this container" as the Provider, press **Save**, then press **Verify**.

Installing, updating or removing Claude Code needs a restart. [Claude Code's model configuration](https://code.claude.com/docs/en/model-config#model-aliases) gives the minimum version for Sonnet 5.5. If Claude Code rejects the token, Verify shows it.

npm 12 skips the install script unless you allow it. On npm 12, run `podman exec -it <container> npm config set "allow-scripts=@anthropic-ai/claude-code" --location=user` first. The image's npm is 11.20.0 and needs no change.

## Use Codex on the container

1. Install Codex into the volume:

   ```sh
   podman exec -it <container> npm install --global @openai/codex
   ```

2. Restart the Instance so it finds the tool:

   ```sh
   podman restart <container>
   ```

3. Sign in on the server:

   ```sh
   podman exec -it <container> codex login --device-auth
   ```

   Codex prints a link and a code. Open the link on any device, enter the code and approve. The app passes no token variable to Codex, so a token set in the container's environment does not sign Codex in. The login is saved in `/data/codex/auth.json` in the volume.

4. Open Settings, choose "Codex in this container" as the Provider, press **Save**, then press **Verify**. Settings shows a recommendation when the installed Codex lists the recommended model and its effort. A model you type must appear in the output of `podman exec <container> codex debug models --bundled`.

Installing, updating or removing Codex needs a restart, because the app reads Codex's model list once at start. At most 2 AI tasks run at once across Claude Code and Codex together. The app never reads or stores the login.

### When the app refuses Codex

Before every task, the app checks what Codex would load. The Provider shows "This provider isn’t available on this instance. Choose another provider.", and the log names the extra tools or counts the extra texts, when the machine has any of these:

- a Codex config file in `/etc/codex` with extra tools or instructions
- an administrator requirement that adds a tool or instructions
- a `config.toml` in `/data/codex` that adds a tool, such as an MCP server, or instructions

Remove the extra configuration, or choose another Provider.

The app keeps `AGENTS.md`, `AGENTS.override.md` and `skills` in `/data/codex` empty on purpose, so Codex loads no instructions from them. It deletes nothing. It does not offer Codex, and the log names the path, when it finds an `AGENTS.md` or `AGENTS.override.md` that is not an empty folder, or a `skills` that is not an empty file.

Run no `codex` command in that home before step 2. A command that loads Codex's skills, such as `codex debug prompt-input`, creates a `skills/.system` folder in that home. The app then refuses the home. If that happened, remove `/data/codex/skills` yourself and restart.

### Follow OpenAI's sign-in rules

[OpenAI's CI guide](https://learn.chatgpt.com/docs/auth/ci-cd-auth) allows ChatGPT-account sign-in only on trusted private infrastructure, such as your own home server. Use one `auth.json` per machine. Never share it between machines, and never put it in logs, a repository or public artifacts. OpenAI recommends API keys for automation, so choose an API Provider for an Import. If Verify says the sign-in was rejected, run the login command again.

## Connect Grok Bot

Threadsift hands X links to Grok Bot, which reads the posts and replies and saves them back. The [Grok Bot README](../../bot/README.md) says how to install and update the bot.

The bot runs in Grok's cloud, so the Instance needs an `https` address that Grok reaches from the internet. The host must be a name or an IPv4 address; a private or loopback host (such as `192.168.1.8` or `localhost`) and an IPv6 literal do not qualify. Set `THREADSIFT_PUBLIC_ORIGIN` to such an address and restart the Instance, because Bot setup offers that address and no other. When the setting is absent, step 2 says it is not set. When it is set to an address that does not qualify, step 2 says the bot cannot use it, so change the value instead of adding one. Open **Bot setup** in the Instance menu and follow its 4 steps: add the template, copy the Instance address and create an agent token, paste the routine's webhook address and key and press **Save**, then press **Send test task**. The task goes through the saved webhook and passes only when the bot posts back a readable Digest, so a pass proves the webhook, the routine, the bot's skill and the Instance address saved in the bot. It costs the bot one run. The Grok Bot section of Settings holds the same address and key fields and a **Test** button that sends a harmless ping, which proves only that the routine woke.

In Settings, X posts, choose Auto (the default), Grok Bot or X API (paid). On the container you can also choose the grok CLI. The Auto line names the reader it would use now and explains why. Auto sends a pasted link to the saved bot when its settings can send. Otherwise the container fetches it with the grok CLI when the CLI is installed, whether or not it is signed in. Otherwise Threadsift reads it through the X API when an X API Bearer token is saved, which can spend the owner's X API credit. Auto does not move on to the X API after the CLI fails. With no reader available, the link stays a Link-only Item. [Fetchers](../architecture/fetchers.md), X, holds the rules of each choice.

When you ask the bot to import all your bookmarks, it saves the links first. If Grok Bot reads the threads, its X archive search allows 30 calls a minute and 1,000 a day. Reading replies for thousands of bookmarks can take days. The grok CLI reads threads without using that allowance. X does not publish limits for the bot's bookmark tools.

To use the paid reader, follow [Add an X API Bearer token](x-api-token.md) to review the developer account risk, set spend limits and save the token.

## Use the grok CLI for X posts on the container

When no usable Grok Bot is saved, or when you choose the grok CLI in the X posts section, Threadsift can fetch a pasted X post and its replies on the container by running the grok command-line tool (the grok CLI) on the server. The image ships no grok CLI, and nothing in the app installs it. Everything stays in the folder `/data/grok` of the volume. The Cloudflare Worker install has no such tool, so there a pasted X link needs a Grok Bot or a saved X API token, and stays a Link-only Item without either.

1. Install the grok CLI into the volume (the image has `curl` for the installer):

   ```sh
   podman exec -it -e HOME=/data/grok -e GROK_BIN_DIR=/data/grok/bin <container> bash -c 'curl -fsSL https://x.ai/cli/install.sh | bash'
   ```

2. Restart the Instance so it finds the tool:

   ```sh
   podman restart <container>
   ```

3. Sign in on the server:

   ```sh
   podman exec -it -e HOME=/data/grok <container> grok login --device-auth
   ```

   The tool prints a link and a code. Open the link on any device, enter the code and approve. The login is saved in `/data/grok/auth.json` in the volume.

4. Open Settings. The "X posts" section shows the grok CLI as signed in. Paste an X link. The Item shows the post and its replies like a Reddit thread.

Installing or removing the CLI needs a restart. Threadsift updates it on its own, as [How Threadsift updates the grok CLI](#how-threadsift-updates-the-grok-cli) says. A signed-out CLI leaves a Link-only Item with no Try again button. Sign in, then paste the link again.

### Cost and risk

Every fetch is one run on the owner's Grok plan and counts against its usage. At most 2 fetches run at once. Each check of a new or changed binary adds 2 runs.

A fetch run can reach xAI's web search and page-open tools, which grok 1.0.77 cannot turn off without losing the X tools. A hostile reply could make the run open a public web page, which sends public post text and the Grok account's saved rules to that page. Use a Grok account kept for this server, with no private rules saved in it. The run reaches no tool of the server, and the app never reads or copies the login file. [Fetchers](../architecture/fetchers.md) holds the isolation rule.

### When the app refuses the grok CLI

The app checks the grok CLI before the first fetch after it starts, and again whenever the installed binary changes. It makes a test run and a probe run that asks the CLI to write a file, read a file and run a shell command. It refuses the CLI when a run lists a local tool, a file appears, or the probe's answer holds the content of the file it asked to read. While it refuses, X links stay Link-only Items and Settings shows "grok CLI: not supported" with the version. Replace the CLI, or restart the Instance, to run the check again.

### How Threadsift updates the grok CLI

Once a day, when no X link is being read, the app asks the grok CLI for a newer version with the CLI's own `grok update` command. It downloads the newer version next to the one in use, checks it as above, and switches to it only when the check passes. X links are read with the version in use the whole time. A version that fails the check is not used: Settings shows it as "Skipped version" with the reason, and the app tries again when a newer version comes out.

The container image sets `THREADSIFT_GROK_AUTO_UPDATE=true`. To turn the update off, add `THREADSIFT_GROK_AUTO_UPDATE=false` to `~/threadsift.env` as one more line and recreate the container. The app then never starts the update command, and you update the CLI yourself with the install command of step 1. Outside the image, for example a Node target started with `pnpm dev`, the variable defaults to `false`, so the app never replaces the grok CLI of a developer's machine.

Threadsift reads the link again when the grok CLI returns an answer that fails its schema. It also reads the link again when the CLI reports that a post is not found and the check against X does not show the post is gone, or when the check against X refuses the root post of the answer. The first new read starts 30 seconds later and the second 120 seconds later. After the second new read, the Item ends as a Link-only Item. A reply that fails the check against X is left out, and the Item says that further replies were not saved.

## Compare Providers

The comparison tool runs the same Digest task through several Providers and records the results. It chooses no default model. Run it from this checkout with Node, through `direnv exec .`, as the steps below show.

Workers AI bills by use. Leave `CLOUDFLARE_WORKERS_AI_TOKEN` unset in a comparison run, so that the `workers-ai` row records `workers-ai-credentials-missing` and no call is sent. No comparison run calls Workers AI, the owner's included.

1. Choose the Items to compare from the owner's library. The tool accepts one or more Items. Put their numeric Item ids, or their original or normalized URLs, in a JSON array outside every git checkout.
2. Make an output folder outside every git checkout, and keep the Item list there as `items.json`. Capture the inputs from the container's SQLite database, with read access to the data volume:

   ```sh
   mkdir -m 700 /tmp/threadsift-comparison
   direnv exec . node tools/provider-comparison.ts capture /path/to/data/threadsift.db /tmp/threadsift-comparison/items.json /tmp/threadsift-comparison
   ```

   The command prints the capture folder. Keep its `inputs.json`, which freezes the app's selected comments, catalog and linked-page text together. Use that same file in later runs, even if the library changes. An `inputs.json` from an older capture can hold the record `provider-may-not-read` for an Item that capture skipped. A run reads that file and records the Item as unavailable with that reason. Capture the Item list again to include the Item.

   Capture changes no library data. It reuses a current model Digest input when one exists, and otherwise prepares one from the Item and its linked page through the app's core functions. When it prepares an input for an Item with stored post text, it reads that text from the `files` folder beside the database, so copy that folder beside a copy of the database; an Item whose text file is missing gets the reason `post-text-unreadable`. An Item without usable content gets a reason in each Provider's record. If linked GitHub pages need the library's saved GitHub token, inject that Instance's `THREADSIFT_SECRET_KEY` for capture. If capture reports `Duplicate Items`, remove the repeated selector and capture again.

3. Create `providers.json` outside the checkout. `ProvidersSchema` defines the fields. Each row has a unique `id`, a `provider` and an explicit `model`. A Claude Code or Codex row may include an `effort`.
   - Use `claude-code`, `codex`, `workers-ai`, `openrouter` and `grok-bot` as the `provider` values.
   - Use different ids to compare two efforts on one model without changing the Item list.
   - OpenRouter accepts only model ids that end in `:free`, and the tool sends the app's zero-price routing limit as well. The free router and the CLI defaults are unsuitable here, because the executors do not report which model actually answered. Keep the key's own free-only guardrail enabled.
4. Sign in to the CLIs with their own commands, as this guide describes.
   - Set `CLAUDE_CONFIG_DIR` or `CLAUDE_CODE_OAUTH_TOKEN` for Claude Code, and `CODEX_HOME` for the reserved Codex home. Keep both CLI home paths outside every git checkout. The tool checks their location before it starts a CLI, and it uses the app's isolation checks without reading login files.
   - A `cli-missing` record means the executable was not found. For a Codex `cli-setup-refused` record, read the `event` field of the JSON line on stderr. `codex-home-refused` means the Codex home holds an entry the app refuses, and its `path` field names the entry. `codex-catalog-refused` means the bundled model list did not load.
   - Inject `OPENROUTER_API_KEY` from the secret store into the environment.
   - Put no secret in either JSON file or in a command argument.
5. Start the comparison, and replace the capture path with the one printed in step 2:

   ```sh
   direnv exec . node tools/provider-comparison.ts run /tmp/threadsift-comparison/inputs-XXXXXX/inputs.json /tmp/threadsift-comparison/providers.json /tmp/threadsift-comparison
   ```

   The command prints a new run folder. Run it again with the same files to get a second set. Direct any captured terminal output to a file outside the repository too.

### Read the results

Each run folder holds `inputs.json`, `manifest.json` and `records.jsonl`. The snapshot hash, the source revision and the Provider models in the manifest identify comparable runs.

- Item references belong to the captured library. A refreshed Item keeps its id but can have a different generation, and an unrelated library can reuse the id. The captured text and the snapshot hash keep the comparison tied to its original inputs.
- Capture and run need committed Digest-contract files, and the manifest keeps both revisions. If those files changed between the two revisions, capture the Item list again. A Provider or model change can reuse a capture while they stay unchanged.
- Records hold the model's Digest and the Kept comment ids the app would publish. Each pair has an elapsed time around the executor call and its result check, which leaves out Provider startup, input capture and disk writes.
- Calls run one at a time, with the app's AI call deadline and no retry. A refusal or a missing login does not end the run. A call that throws records the reason `executor-failed` and the error's class name in `error`. A Provider that fails to start records the `availability` `provider-initialization-failed` and the class name in `availabilityError`. Neither record holds message text.
- Workers AI sends a call only when `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_WORKERS_AI_TOKEN` both hold a value. With the token unset, the comparison sends no call. Grok Bot records `bot-callback-fixed-to-live-instance`, because its routine answers the live Instance. The comparison sends it no webhook and changes no bot settings.
