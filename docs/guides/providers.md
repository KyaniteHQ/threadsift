# Set up a Provider

An API Provider needs only the fields Settings shows. Fill them in, press **Save**, then press **Verify**. When you change the Base URL, type the API key again, because Settings sends a key only to the Base URL you typed it with. For an OpenAI-compatible URL such as Ollama that accepts requests without authentication, leave **API key** blank.

A Base URL takes no query part (`?…`) and no fragment (`#…`), and Settings refuses one. Azure OpenAI works without one: use `https://<resource>.openai.azure.com/openai/v1/`, which needs no `api-version` ([Azure OpenAI v1 API](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle)).

The container image ships no AI command-line tool. Everything you install or sign in to stays in its `/data` volume. In the commands below, replace `<container>` with the container's name, which is `threadsift` if you followed the README.

## Choose a model and effort

For Claude Code and Codex, use **Model and effort** in Settings to choose what runs. The saved choice applies to Verify and to every other AI task.

| Choice | What runs | Fields |
|---|---|---|
| Recommended | The pair named in Settings. It appears when the installed CLI supports the pair. | None |
| CLI defaults | The CLI's own model and effort, also after a CLI update. | None |
| Custom | The Model, the Effort, or both. | Model, Effort |

- Codex offers the visible models of its bundled catalog. Run `podman exec <container> codex debug models --bundled` to see them, with `supported_reasoning_levels` and `default_reasoning_level`.
- Claude Code has no command that lists models, so Threadsift offers the aliases of [Claude Code's model configuration](https://code.claude.com/docs/en/model-config). That page lists fewer levels for some models, such as Opus 4.6 and Sonnet 4.6, which have no `xhigh`. Claude Code runs a level a model does not support as the highest level it supports at or below it.

### Effort for an API Provider

Anthropic, xAI and OpenRouter show an **Effort** list under **Model** when the Provider's model list reports levels for the chosen model. OpenAI's model list reports no levels, so OpenAI and an OpenAI-compatible URL show no Effort list.

- Press **Verify** after you save a level. **Save** does not ask the Provider, so a level the Provider has stopped reporting fails only at **Verify** or at the next AI task. To clear it, choose **Model default**, or type a model name in **Model** and save again.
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

4. Open Settings, choose "Claude Code in this container" as the Provider, press **Save**, then press **Verify**.

Installing, updating or removing Claude Code needs a restart. [Claude Code's model configuration](https://code.claude.com/docs/en/model-config#model-aliases) gives the minimum version for Sonnet 5.5.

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

4. Open Settings, choose "Codex in this container" as the Provider, press **Save**, then press **Verify**.

Installing, updating or removing Codex needs a restart.

### When the app refuses Codex

When Settings shows "This provider isn’t available on this instance. Choose another provider." for Codex, the log names the cause. The app refuses Codex when its configuration adds tools or instructions, from `/etc/codex`, an administrator requirement, or `/data/codex/config.toml`. It also refuses Codex when `AGENTS.md`, `AGENTS.override.md` or `skills` in `/data/codex` holds anything, because the app keeps them empty so Codex loads no instructions from them. Remove the extra configuration or content, or choose another Provider.

Run no `codex` command in that home before step 2. A command that loads Codex's skills, such as `codex debug prompt-input`, creates a `skills/.system` folder in that home, and the app then refuses the home. If that happened, remove `/data/codex/skills` yourself and restart.

### Follow OpenAI's sign-in rules

[OpenAI's CI guide](https://learn.chatgpt.com/docs/auth/ci-cd-auth) allows ChatGPT-account sign-in only on trusted private infrastructure, such as your own home server. Use one `auth.json` per machine. Never share it between machines, and never put it in logs, a repository or public artifacts. OpenAI recommends API keys for automation, so choose an API Provider for an Import. If Verify says the sign-in was rejected, run the login command again.

## Connect Grok Bot

Threadsift hands X links to Grok Bot, which reads the posts and replies and saves them back. The [Grok Bot README](../../bot/README.md) says how to install and update the bot.

The bot runs in Grok's cloud, so it needs a public `https` address for the Instance. Set `THREADSIFT_PUBLIC_ORIGIN` to that address, then recreate the container or deploy the Worker. Then open **Bot setup** in the Instance menu and follow its 4 steps. **Send test task** costs the bot one run.

In Settings, X posts, choose the reader of pasted X links: Auto (the default), Grok Bot, X API (paid), or the grok CLI on the container. The Auto line names the reader it would use now. Auto uses the bot when it can send. Otherwise it uses the grok CLI when the CLI is installed, signed in or not. Otherwise it uses the X API when a Bearer token is saved, which spends your X API credit. With none of them, the link stays a Link-only Item. Auto never moves on to the X API after the CLI fails.

When you ask the bot to import all your bookmarks, it saves the links first. If Grok Bot reads the threads, its X archive search allows 30 calls a minute and 1,000 a day. Reading replies for thousands of bookmarks can take days. The grok CLI reads threads without using that allowance. X does not publish limits for the bot's bookmark tools.

To use the paid reader, follow [Add an X API Bearer token](x-api-token.md) to review the developer account risk, set spend limits and save the token.

## Use the grok CLI for X posts on the container

With no usable Grok Bot saved, or with the grok CLI chosen under X posts, the container can fetch a pasted X post and its replies with the grok command-line tool (the grok CLI). The image ships no grok CLI, and nothing in the app installs it. Everything stays in `/data/grok` of the volume. A Cloudflare Instance has no grok CLI.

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

Installing or removing the CLI needs a restart. A signed-out CLI leaves a Link-only Item with no Try again button. Sign in, then paste the link again.

### Cost and risk

Every fetch is two runs on the owner's Grok plan and counts against its usage: a short run that only lists the tools the CLI offers, then the fetch itself. At most 2 fetches run at once. The first fetch after the app starts, and the first fetch on a binary that something other than the app's own update replaced, is three runs, because the check adds a probe run to the listing run. A downloaded update is checked with two runs before it replaces the binary, so the first fetch on it is two runs.

A fetch run can reach xAI's web search and page-open tools, which grok 1.0.77 cannot turn off without losing the X tools. A hostile reply could make the run open a public web page, which sends public post text and the Grok account's saved rules to that page. Use a Grok account kept for this server, with no private rules saved in it. The run reaches no tool of the server. Each fetch run and each check run gets a copy of the login file in a folder of its own, so none of them holds the path of the real `/data/grok/auth.json`. The two status reads of Settings (the version and the sign-in state) use the real file. [Fetchers](../architecture/fetchers.md) holds the isolation rule.

### When the app refuses the grok CLI

The app checks the grok CLI before the first fetch after a start, and again whenever the installed binary changes. While the check refuses the CLI, X links stay Link-only Items and Settings shows "grok CLI: not supported" with the version. Replace the CLI, or restart the Instance, to run the check again.

### How Threadsift updates the grok CLI

Once a day, the app runs the CLI's own `grok update` command. It uses the new version only after it passes the same check. Settings shows a version that fails as "Skipped version" with the reason.

The container image sets `THREADSIFT_GROK_AUTO_UPDATE=true`. To turn the update off, add `THREADSIFT_GROK_AUTO_UPDATE=false` to `~/threadsift.env` as one more line and recreate the container. An empty value counts as unset and turns the update off too. You then update the CLI yourself with the install command of step 1. Outside the image, for example a Node target started with `pnpm dev`, the variable defaults to `false`, so the app never replaces the grok CLI of a developer's machine.
