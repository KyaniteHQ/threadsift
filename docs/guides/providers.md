# Set up a Provider

| Provider | Container | Cloudflare |
| --- | --- | --- |
| [Claude Code](#use-claude-code-on-the-container) | Yes | No |
| [Codex](#use-codex-on-the-container) | Yes | No |
| [Grok Bot](#connect-grok-bot) | Yes | Yes |

On Cloudflare, Grok Bot is the only Provider, because a Worker cannot run a program. Settings takes no API key of an AI service.

The container image ships no AI command-line tool. Everything you install or sign in to stays in its `/data` volume. In the commands below, replace `<container>` with the container's name, which is `threadsift` if you followed the README.

## Choose a model and effort

For Claude Code and Codex, use **Model and effort** in Settings to choose what runs. The saved choice applies to Verify and to every other AI task. With Claude Code, Verify names the model that answered.

| Choice | What runs | Fields |
|---|---|---|
| Recommended | The pair named in Settings. It appears when the installed CLI supports the pair. | None |
| CLI defaults | The CLI's own model and effort, also after a CLI update. | None |
| Custom | The Model, the Effort, or both. | Model, Effort |

- Codex offers the visible models of its bundled catalog. Run `podman exec <container> codex debug models --bundled` to see them, with `supported_reasoning_levels` and `default_reasoning_level`.
- Claude Code offers the models that the installed program lists when the Instance starts, each with the version it runs. The list calls no model. A listed name is an alias, so after an update of Claude Code and a restart it can run a newer model. To stay on one version, choose **Other…** and enter its full name, such as `claude-opus-5-6`. When the program gives no list, Threadsift offers the aliases of [Claude Code's model configuration](https://code.claude.com/docs/en/model-config) without a version. That page lists fewer levels for some models, such as Opus 4.6 and Sonnet 4.6, which have no `xhigh`. When a model does not support a level, Claude Code runs the highest level that model supports below it.

## Use Claude Code on the container

1. Install Claude Code into the volume:

   ```sh
   podman exec -it <container> npm install --global @anthropic-ai/claude-code
   ```

2. Restart the Instance so it finds the tool:

   ```sh
   podman restart <container>
   ```

3. Sign in, in one of three ways. Log in and follow the prompts:

   ```sh
   podman exec -it <container> claude auth login
   ```

   Or get a token on any machine where Claude Code is signed in:

   ```sh
   claude setup-token
   ```

   Or make an API key in the [Claude Console](https://platform.claude.com). It spends the credit of your Console organization, not your Claude plan. When the credit or the spending limit is used up, Verify says so and new Digests fail. Threadsift tries one of the missing Digests again every day and makes the rest once that works. To start sooner when there is credit again, press **Save** under **AI Provider**.

   Start the container with the token in the `CLAUDE_CODE_OAUTH_TOKEN` environment variable, or with the key in `ANTHROPIC_API_KEY`. When both are set, Claude Code uses the key. Keep `--env-file "$HOME/threadsift.env"` on the run command, because a container started without it has no secret key, and add `--env` with the variable's name beside it. Set the variable when the container starts. An export in a later `podman exec` shell does not reach the running app.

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

Installing, updating or removing Codex needs a restart. A new Codex can offer tools that Threadsift does not switch off, and then it runs no task with it. To see before the restart whether the installed Codex passes, run the check. It asks for a Digest with the recommended model and for a picture, and calls no model:

```sh
podman exec <container> node src/targets/node/codex-check.ts && echo passed
```

### Pictures that Codex makes

While Codex is signed in with a ChatGPT plan, it also makes a picture for each Item that has a Digest and no picture. This starts by itself, whichever Provider you chose. Each picture counts against the allowance of your plan. A Codex that is signed in with an API key makes no pictures, because each one would be billed. Codex gets the title and the Tags of the Item, and never its text. When a later fetch brings a picture of the Item's own, that one takes the place of the made one.

When a picture comes, and what happens when it does not:

- A new Item gets its picture about a minute after its Digest. When several Items wait, the newest comes first, one a minute.
- Codex makes at most 20 pictures in 24 hours. The other Items follow by themselves.
- When a run fails, for example at the limit of your plan, all pictures pause for about an hour. The next run takes another Item, and the failed one comes up again after a day.
- While Codex is signed out or busy, or when the app stops during a run, no Item loses its turn. The app looks again after about 5 minutes.
- When Codex answers without a usable picture, the Item is tried on 3 days, and then again only after its next fetch.

A run without a picture writes `picture-not-made` with the reason to the log. A signed-out Codex logs nothing, and one that is signed in with an API key logs one line an hour at most.

There is no switch for it. To stop it, sign Codex out. Codex then also stops as your Provider:

```sh
podman exec -it <container> codex logout
```

**Card images** in the look settings hides a made picture in the lists; the Reader still shows it. It does not stop Codex from making them.

Codex makes pictures only where the app can close every other file to it. That needs the `npm install` of step 1 and a Linux kernel with Landlock.

### When the app refuses Codex

When the app cannot start Codex, Settings lists "Codex in this container" under "Not available on this instance" and gives the reason: the `codex` program is not on the `PATH`, its home folder holds content that the app keeps empty (the reservation described below), or `codex debug models --bundled` returned no usable model catalog. Fix the cause and restart the container.

When Settings shows "This provider isn’t available on this instance. Choose another provider." for Codex, the log names the cause. The app refuses Codex when its configuration adds tools or instructions, from `/etc/codex`, an administrator requirement, or `/data/codex/config.toml`. It also refuses Codex when `AGENTS.md`, `AGENTS.override.md` or `skills` in `/data/codex` holds anything, because the app keeps them empty so Codex loads no instructions from them. Remove the extra configuration or content, or choose another Provider.

Run no `codex` command in that home before step 2. A command that loads Codex's skills, such as `codex debug prompt-input`, creates a folder `.system` under `skills` in that home, and the app then refuses the home. If that happened, remove `/data/codex/skills` yourself and restart.

### Follow OpenAI's sign-in rules

[OpenAI's CI guide](https://learn.chatgpt.com/docs/auth/ci-cd-auth) allows ChatGPT-account sign-in only on trusted private infrastructure, such as your own home server. Use one `auth.json` per machine. Never share it between machines, and never put it in logs, a repository or public artifacts. OpenAI recommends API keys for automation, so choose another Provider for a large Import. If Verify says the sign-in was rejected, run the login command again.

## Connect Grok Bot

Threadsift sends X links to Grok Bot, which reads the posts and replies and saves them back. The [Grok Bot README](../../bot/README.md) says how to install and update the bot.

The bot runs in Grok's cloud, so it needs a public `https` address for the Instance. Set `THREADSIFT_PUBLIC_ORIGIN` to that address, then recreate the container or deploy the Worker. Then open **Bot setup** in the **Menu** and follow its 4 steps. **Send test task** costs the bot one run.

To make Digests and Related Items with Grok Bot too, open **Settings**, then **AI Provider**. Choose "Grok Bot" as the Provider, press **Save**, then press **Verify**.

In **Settings**, then **X posts**, choose the reader of pasted X links: Auto (the default), Grok Bot or X API (paid). With Auto chosen, the help beside **Read X links with** names the reader it would use now. Auto uses the bot when it can send. Otherwise it uses the X API when a Bearer token is saved, which spends your X API credit. With neither, the link stays a Link-only Item that shows the post in X's own box. Threadsift reads it after you connect a reader.

When you ask the bot to import all your bookmarks, it saves the links first. If Grok Bot reads the threads, its X archive search allows 30 calls a minute and 1,000 a day. Reading replies for thousands of bookmarks can take days. X does not publish limits for the bot's bookmark tools.

To use the paid reader, follow [Add an X API Bearer token](x-api-token.md) to review the developer account risk, set spend limits and save the token.
