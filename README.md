# Threadsift

Threadsift is a reading library you host yourself. Paste a link to something you saved, and an agent keeps the useful parts and grows a small wiki of your library. You read, search and filter everything on one page.

v1 is not released, so do not use Threadsift for real yet.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kyanitehq/threadsift/tree/release)

Read [the steps for the button](README.md#deploy-on-cloudflare) first: it needs the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/), at least $5 a month, and two secrets that you create. Or [run the container on your machine](README.md#try-it-on-your-machine) for free.

**Or let your coding agent install it.** Paste this into Claude Code, Codex, Cursor or another agent on your computer:

```text
Install Threadsift for me. Download this guide with curl, read all of it, and follow it step by step:
https://raw.githubusercontent.com/KyaniteHQ/threadsift/main/docs/guides/install-with-an-agent.md

First ask me where it should run: on this computer (free) or on Cloudflare (paid plan).
I sign in to Cloudflare myself. Keep secrets out of this chat, and ask me before anything
that costs money or changes something I already have.
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/library-dark.webp">
  <img src="docs/assets/library-light.webp" alt="The library. It opens with the Item to continue, the newest Items of today and an older one. Under them stand the search field, the filters and the Items, each with its title, its Summary and a picture or a few of its own words.">
</picture>

## What it does

### Read the Summary and Kept comments

An agent writes a Digest for each Item that has text: a clean title, a Topic, up to 3 Tags, a two-line Summary and Key points. For a Reddit or X thread, the agent also keeps only the comments that add something. A Kept comment adds a fact, a fix, a working link or command, first-hand experience or a real counterargument. Once a thread has a Digest, its Item in the library counts them, such as `64 comments, 5 kept`. Comments you highlighted stay visible even if the agent skipped them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/reader-dark.webp">
  <img src="docs/assets/reader-light.webp" alt="The Reader of a Reddit thread, scrolled to its comments. Five Kept comments show, and a line marks a comment the Digest did not keep.">
</picture>

### Search and filter the library

Search covers the title, the post text, the Kept comments, the Summary, the Tags, your Highlights and your Notes. The library opens with the Items you still have to read, and its other views show the ones you started and all of them. Filter by Source, Topic and Tag, and order the list by newest saved, oldest saved or newest posted. An Item opens as a full page, and Back returns you to your place in the list. Above the list stand the Item you were reading, the newest Items of today and one older Item you have not read.

### Highlights and Notes

In the Reader, select a passage from the post text or a comment to keep it as a Highlight. Write one Note on any Item. The Highlights page lists every Highlight and Note, newest first, and each one links back to its place in the Reader.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/highlights-dark.webp">
  <img src="docs/assets/highlights-light.webp" alt="The Highlights page: two Highlights and two Notes, each under the title of its Item.">
</picture>

### Let the agent keep a wiki of the library

As Items arrive, the agent writes an overview for each Topic page and picks up to five Related Items for each new Item. The Index lists the Topics, and the Log lists the library's changes, such as published Digests, Topic overviews and accepted merges. Read how these parts fit together in the [library wiki guide](docs/wiki.md). Each week, the agent checks the library and may propose changes, such as merging two Tags. You choose which of those [Proposals](docs/wiki.md#proposals) to accept.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/topic-dark.webp">
  <img src="docs/assets/topic-light.webp" alt="A Topic page named Home servers: the agent's overview with links to the Items it came from, then the list of the Topic's Items with their Summaries.">
</picture>

### Choose a look

Settings has 4 Styles. Each has its own layout, type and colours.

| Style | What it looks like |
| --- | --- |
| Marker (default) | Heavy slab serif titles and pen strokes in the colour of the Topic |
| Desk | Paper cards on a grey desk |
| Field | Bold sans serif titles under a dark green band |
| Gallery | The Item to continue on a dark wall, beside a list of titles |

<img src="docs/assets/styles.webp" alt="The library in Light in four Styles. From the top left: Marker, Desk, Field and Gallery.">

The 4 Themes are Light, Dark, Sepia and System, which follows your device. You can also set the text size, the text width and the card images. Every page fits a phone, where Library, Index and Highlights stand in a bar at the bottom.

<img src="docs/assets/phone.webp" alt="Three phone screens: the library in Marker with Light, an article in Field with Dark, and the Home servers Topic page in Gallery with Sepia.">

## Ways to save a link

- Paste a link into the box at the top of the library. Pasting a link you already saved refreshes that Item.
- Import a pasted or uploaded list of links at `/import`.
- Share a link from your phone. You can install Threadsift as a web app, and the Android Share menu sends the link into the same Paste.
- Save a Reddit thread or a web page from your own browser tab with the Extension. The Extension works in desktop Chrome and Firefox. For a Reddit thread, it reads the post and its comments through your signed-in tab.
- Send links from a script with the HTTP API and an agent token you create in Settings. `/api/openapi.json` on your Instance describes the REST routes.
- Let an agent search, read and add Items over MCP at `/mcp`. The agent uses its own agent token.
- Send X links to your Threadsift bot. The bot reads each post, its replies, its photos and the posts it quotes, and saves them back to Threadsift. The [Threadsift bot guide](bot/README.md) says how to install the bot, and the Bot setup page of the app walks through it.

## Bring your own AI

Pick a Provider in Settings to run the agent. Both install targets support Anthropic, OpenAI, xAI, OpenRouter, an OpenAI-compatible address, and Grok Bot. The container also supports Claude Code and Codex signed in on your server. On Cloudflare, Threadsift also supports Workers AI, and an OpenAI-compatible address must use public HTTPS. See [how to set up a Provider](docs/guides/providers.md).

## Install Threadsift

| Container | Cloudflare |
| --- | --- |
| A machine that can run Podman or Docker, a persistent data volume, and a secret key. The commands below use Podman, `openssl`, and Bash or Zsh. | A GitHub account, and a Cloudflare account on Workers Paid with R2 turned on. The commands below use `openssl`. |
| [Start the container](README.md#try-it-on-your-machine) | [Deploy on Cloudflare](README.md#deploy-on-cloudflare) |

### Deploy on Cloudflare

You need a GitHub account, `openssl`, and a Cloudflare account on the Workers Paid plan with R2 turned on.

1. Open [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/kyanitehq/threadsift/tree/release), choose your GitHub account and select **Create private Git repository**. If Cloudflare shows a list of your repositories after you connect GitHub, open the link again.
2. Choose a project name that no Worker, D1 database, R2 bucket or Queue in your account has. The database, bucket and Queue take their names from it.
3. Fill in the two secrets:
   - `THREADSIFT_SECRET_KEY`, the output of `openssl rand -hex 32`. It encrypts the keys you save in Settings. Keep a private backup of it for the lifetime of the Instance.
   - `SETUP_CODE`, the output of `openssl rand -hex 16`.

   If the form has no field for one or both, finish step 5 first. Then open the new Worker in the Cloudflare dashboard, choose **Settings**, and add each missing secret under **Runtime variables and secrets** with **Secret** checked. Deploy that change before step 6.
4. Change the deploy command to `npx cf deploy --prebuilt --force`. Without `--force`, updates stop after you change something in the Cloudflare dashboard.
5. Turn off **Enable Preview builds** and choose **Deploy**.
6. When the build finishes, open the Worker URL. Enter the setup code, save the owner key, tick **This key is saved** and choose **Continue** to activate it.

Then [set up updates](docs/guides/self-hosting.md#update-an-instance-on-cloudflare). See also how to [fix an expired GitHub authorization](docs/guides/self-hosting.md#fix-an-expired-github-authorization) or [deploy from a checkout](docs/guides/self-hosting.md#deploy-on-cloudflare-from-a-checkout) instead.

### Try it on your machine

Install [Podman](https://podman.io/docs/installation). On macOS and Windows, start a Podman machine first.

1. Create the secret key. The command stops without changing a file that already exists.

   ```sh
   (set -Ceu; umask 077; key=$(openssl rand -hex 32); printf 'THREADSIFT_SECRET_KEY=%s\nTHREADSIFT_RESET_CODE_IN_LOG=true\n' "$key" > "$HOME/threadsift.env")
   ```

   Back up `~/threadsift.env`. Threadsift uses the key in this file to encrypt the keys you save in Settings. [Keep the secret key](docs/guides/self-hosting.md#keep-the-secret-key) says what happens if you lose it. The second line lets the **Reset owner key** screen write a reset code to the container’s log if you lose the owner key. [Reset a lost owner key](docs/guides/self-hosting.md#reset-a-lost-owner-key) says when to remove it.

2. Start the Instance:

   ```sh
   podman run --detach --name threadsift --pull=newer --publish 127.0.0.1:8080:8080 --volume threadsift-data:/data --env-file "$HOME/threadsift.env" ghcr.io/kyanitehq/threadsift:main
   ```

3. Read the setup code:

   ```sh
   podman logs threadsift
   ```

   Until you set up the owner, the Instance logs a new `Setup code: <code>` line each time it starts. Only the newest code works. If the line is not there yet, run the command again after a few seconds.

4. Open http://127.0.0.1:8080 in your browser. Enter the setup code, save the owner key, tick **This key is saved** and choose **Continue** to activate it.
5. Open Settings, then AI Provider, and choose a Provider. If it needs an API key, Claude Code or Codex on the container, or Grok Bot, follow the [Provider setup guide](docs/guides/providers.md). Press **Save**, then press **Verify**. Verify writes one small real Digest without adding an Item.
6. Paste your first link.

The Instance responds only on this machine, over plain HTTP. To reach it from other devices, read [Run Threadsift on your own server](docs/guides/self-hosting.md).

## Status

The [roadmap](roadmap.md) lists the work before the first release and what is not verified yet.

## Find your way around

- [Decisions and evidence](docs/architecture/decisions-and-evidence.md): why Threadsift is built the way it is.
- [The glossary](GLOSSARY.md): the words the project uses, such as Item, Digest and Provider.
- [The guides](docs/guides/): the guides for running and setting up an Instance.
- [The design folder](design/) and [the design system](DESIGN.md): the tokens, and the look and components every screen follows.

## License

Copyright (C) 2026 Kyanite Labs.

Threadsift is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). See the [license text](LICENSE). Only collaborators can open a pull request. A collaborator other than the owner signs the [Threadsift contributor licence agreement](CLA.md) in a comment on their pull request.
