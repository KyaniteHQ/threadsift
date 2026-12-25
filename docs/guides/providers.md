# Set up a Provider

An API Provider needs only the fields Settings shows. Fill them in, press **Save**, then press **Verify**. When you change the Base URL, type the API key again, because Settings sends a key only to the Base URL you typed it with. For an OpenAI-compatible URL such as Ollama that accepts requests without authentication, leave **API key** blank.

A Base URL takes no query part (`?…`) and no fragment (`#…`), and Settings refuses one. Azure OpenAI works without one: use `https://<resource>.openai.azure.com/openai/v1/`, which needs no `api-version` ([Azure OpenAI v1 API](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle)).

The container image ships no AI command-line tool. Everything you install or sign in to stays in its `/data` volume. In the commands below, replace `<container>` with the container's name, which is `threadsift` if you followed the README.

## Choose a model and effort

For Claude Code and Codex, use **Model and effort** in Settings to choose what runs. The saved choice applies to Verify and to every other AI task. When the Provider reports which model answered, Verify names it.

| Choice | What runs | Fields |
|---|---|---|
| Recommended | The pair named in Settings. It appears when the installed CLI supports the pair. | None |
| CLI defaults | The CLI's own model and effort, also after a CLI update. | None |
| Custom | The Model, the Effort, or both. | Model, Effort |

- Codex offers the visible models of its bundled catalog. Run `podman exec <container> codex debug models --bundled` to see them, with `supported_reasoning_levels` and `default_reasoning_level`.
- Claude Code offers the models that the installed program lists when the Instance starts, each with the version it runs. The list calls no model. A listed name is an alias, so after an update of Claude Code and a restart it can run a newer model. To stay on one version, choose **Other…** and enter its full name, such as `claude-opus-5-6`. When the program gives no list, Threadsift offers the aliases of [Claude Code's model configuration](https://code.claude.com/docs/en/model-config) without a version. That page lists fewer levels for some models, such as Opus 4.6 and Sonnet 4.6, which have no `xhigh`. When a model does not support a level, Claude Code runs the highest level that model supports below it.

### Effort for an API Provider

Anthropic, xAI and OpenRouter show an **Effort** list under **Model** when the Provider's model list reports levels for the chosen model. OpenAI's model list reports no levels, so OpenAI and an OpenAI-compatible URL show no Effort list.

- Press **Verify** after you save a level. **Save** does not ask the Provider, so a level the Provider has stopped reporting fails only at **Verify** or at the next AI task. To clear it, choose **Model default**, or type a model name in **Model** and save again.
- Current Claude models think before they answer, and Anthropic counts the thinking against the output limit. Threadsift adds 16,000 tokens to the limit for it. When a Digest still ends as `cut-off`, choose a lower level.
- Opus 5.6 needs an Anthropic organization that keeps data for 30 days, which is the standard setting. Under zero data retention it can refuse every call ([data retention](https://platform.claude.com/docs/en/models/opus-5-6/migration-guide#data-retention)).
- A higher level can raise what the Provider bills. Anthropic ties effort to the tokens Claude spends ([Effort](https://platform.claude.com/docs/en/build-with-claude/effort)), xAI bills reasoning tokens as part of the consumption ([Reasoning](https://docs.x.ai/developers/model-capabilities/text/reasoning)), and OpenRouter charges reasoning tokens as output tokens and counts them against the output limit ([Reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)). On OpenRouter a long reasoning can leave no room for the answer, and the Digest then ends as `cut-off`.
- **none** and **Model default** differ. **none** is a level that xAI and OpenRouter report for some models, and it turns reasoning off. **Model default** sends no effort setting, so the Provider runs the model's own default, which can reason.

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

4. Open **Settings**, then **AI Provider**. Choose "Claude Code in this container" as the Provider, press **Save**, then press **Verify**.

Installing, updating or removing Claude Code needs a restart. Until the Instance finds the `claude` program on its `PATH`, Settings lists Claude Code under "Not available on this instance" and says so. [Claude Code's model configuration](https://code.claude.com/docs/en/model-config#model-aliases) gives the minimum version for Sonnet 5.6.

npm 12 skips the install script unless you allow it. On npm 12, run `podman exec -it <container> npm config set "allow-scripts=@anthropic-ai/claude-code" --location=user` first.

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

   Codex prints a link and a code. Open the link on any device, enter the code and approve. A token in the container's environment does not sign Codex in. The login is saved in `/data/codex/auth.json` in the volume.

4. Open **Settings**, then **AI Provider**. Choose "Codex in this container" as the Provider, press **Save**, then press **Verify**.

Installing, updating or removing Codex needs a restart.

### When the app refuses Codex

When the app cannot start Codex, Settings lists "Codex in this container" under "Not available on this instance" and gives the reason: the `codex` program is not on the `PATH`, its home folder holds content that the app keeps empty (the reservation described below), or `codex debug models --bundled` returned no usable model catalog. Fix the cause and restart the container.

When Settings shows "This provider isn’t available on this instance. Choose another provider." for Codex, the log names the cause. The app refuses Codex when its configuration adds tools or instructions, from `/etc/codex`, an administrator requirement, or `/data/codex/config.toml`. It also refuses Codex when `AGENTS.md`, `AGENTS.override.md` or `skills` in `/data/codex` holds anything, because the app keeps them empty so Codex loads no instructions from them. Remove the extra configuration or content, or choose another Provider.

Run no `codex` command in that home before step 2. A command that loads Codex's skills, such as `codex debug prompt-input`, creates a `skills/.system` folder in that home, and the app then refuses the home. If that happened, remove `/data/codex/skills` yourself and restart.

### Follow OpenAI's sign-in rules

[OpenAI's CI guide](https://learn.chatgpt.com/docs/auth/ci-cd-auth) allows ChatGPT-account sign-in only on trusted private infrastructure, such as your own home server. Use one `auth.json` per machine. Never share it between machines, and never put it in logs, a repository or public artifacts. OpenAI recommends API keys for automation, so choose an API Provider for an Import. If Verify says the sign-in was rejected, run the login command again.

## Connect Grok Bot

Threadsift sends X links to Grok Bot, which reads the posts and replies and saves them back. The [Grok Bot README](../../bot/README.md) says how to install and update the bot.

The bot runs in Grok's cloud, so it needs a public `https` address for the Instance. Set `THREADSIFT_PUBLIC_ORIGIN` to that address, then recreate the container or deploy the Worker. Then open **Bot setup** in the **Menu** and follow its 4 steps. **Send test task** costs the bot one run.

In **Settings**, then **X posts**, choose the reader of pasted X links: Auto (the default), Grok Bot or X API (paid). With Auto chosen, the help beside **Read X links with** names the reader it would use now. Auto uses the bot when it can send. Otherwise it uses the X API when a Bearer token is saved, which spends your X API credit. With neither, the link stays a Link-only Item.

When you ask the bot to import all your bookmarks, it saves the links first. If Grok Bot reads the threads, its X archive search allows 30 calls a minute and 1,000 a day. Reading replies for thousands of bookmarks can take days. X does not publish limits for the bot's bookmark tools.

To use the paid reader, follow [Add an X API Bearer token](x-api-token.md) to review the developer account risk, set spend limits and save the token.
