# Threadsift

Threadsift is a reading library you host yourself. Paste a link to something you saved, and an agent keeps the useful parts and grows a small wiki of your library. You read, search and filter everything on one page.

v1 is not released, so do not use Threadsift for real yet.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kyanitehq/threadsift/tree/release) or [run the container on your machine](README.md#try-it-on-your-machine). The Cloudflare option needs the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/).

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

Settings has 6 Styles. Each has its own layout, type and colours.

| Style | What it looks like |
| --- | --- |
| Marker (default) | Heavy slab serif titles and pen strokes in the colour of the Topic |
| Desk | Paper cards on a grey desk |
| Ink | One blue ink on cream paper, set in columns |
| Field | Bold sans serif titles under a dark green band |
| Gallery | The Item to continue on a dark wall, beside a list of titles |
| Reading room | Round panels and cards in the colours of the Topics |

<img src="docs/assets/styles.webp" alt="The library in Light in six Styles. From the top left: Marker, Desk, Ink, Field, Gallery and Reading room.">

The 4 Themes are Light, Dark, Sepia and System, which follows your device. You can also set the text size, the text width and the card images. Every page fits a phone, where Library, Index and Highlights stand in a bar at the bottom.

<img src="docs/assets/phone.webp" alt="Three phone screens: the library in Marker with Light, an article in Field with Dark, and the Home servers Topic page in Reading room with Sepia.">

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
| A machine that can run Podman or Docker, a persistent data volume, and a secret key. The commands below use Podman, `openssl`, and Bash or Zsh. | A Cloudflare account on Workers Paid with R2 turned on. For the button, use a GitHub account. For the CLI, use Node 26 or later, pnpm, and `openssl`, and sign in with Wrangler. |
| [Start the container](README.md#try-it-on-your-machine) | [Deploy with the button](README.md#deploy-on-cloudflare) or [deploy with the CLI](docs/guides/self-hosting.md#deploy-on-cloudflare-with-the-cli) |

### Deploy on Cloudflare

You need a GitHub account, `openssl`, and a Cloudflare account on the Workers Paid plan with R2 turned on.

1. Open [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/kyanitehq/threadsift/tree/release) and choose your GitHub account.
2. Choose a project name and names for the D1 database, R2 bucket and Queue. Use names your account does not already have.
3. Select **Create private Git repository**.
4. Run `openssl rand -hex 32` and paste the result into `THREADSIFT_SECRET_KEY`. Keep a private backup of the key for the lifetime of the Instance.
5. Run `openssl rand -hex 16` and paste the result into `SETUP_CODE`.
6. Keep the build command `pnpm run build` and the deploy command `pnpm run deploy`. Choose **Deploy**. When the build finishes, open the Worker URL. Enter the setup code, save the owner key, tick **This key is saved** and choose **Continue** to activate it.

See the guide for [notes on the deploy button](docs/guides/self-hosting.md#deploy-with-the-cloudflare-button), [update setup](docs/guides/self-hosting.md#update-an-instance-on-cloudflare), and [expired GitHub authorization fix](docs/guides/self-hosting.md#fix-an-expired-github-authorization).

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

The [roadmap](roadmap.md) lists the work before the first release, and [Open items and unverified claims](docs/architecture/open-items-and-unverified-claims.md) lists what is not built or not verified yet.

## Find your way around

- [Decisions and evidence](docs/architecture/decisions-and-evidence.md): why Threadsift is built the way it is, with the measurements behind each choice.
- [The glossary](GLOSSARY.md): the words the project uses, such as Item, Digest and Provider.
- [The guides](docs/guides/): the guides for running and setting up an Instance.
- [The design folder](design/) and [the design system](DESIGN.md): the prototype, the tokens, and the look and components every screen follows.

## License

Copyright (C) 2026 Kyanite Labs.

Threadsift is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). See the [license text](LICENSE). Only collaborators can open a pull request. A collaborator other than the owner signs the [Threadsift contributor licence agreement](CLA.md) using the instructions in their pull request.
