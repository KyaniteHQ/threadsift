# Threadsift

Threadsift is a reading library you host yourself. Paste a link to something you saved, and an agent keeps the useful parts and links it to related Items in your library. You read, search and filter everything on one page.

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
  <img src="docs/assets/library-light.webp" alt="The library. Under the search field and the filters stand the Items, each with its title and a picture or a few of its own words.">
</picture>

## What it does

### See what an Item says before you read it

An agent writes a Digest for each Item that has text: a clean title, a Topic, up to 3 Tags and at most 5 Key points, in the language you choose. A short post in that language gets no Key points, because you read it as fast. For an X thread, the agent also keeps up to 3 comments that add something and says what each one adds, unless the comment is shorter than that. A Kept comment adds a fact, a fix, a working link or command, first-hand experience or a real counterargument. Once a thread has a Digest, its Item in the library counts them, such as `64 comments, 3 kept`. Comments you highlighted stay visible even if the agent skipped them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/reader-dark.webp">
  <img src="docs/assets/reader-light.webp" alt="The Reader of an X thread, scrolled to its comments. Three Kept comments show, and a line marks each comment the Digest did not keep.">
</picture>

### Search and filter the library

Search looks through all of an Item: its title, author and website, the post text, every comment it shows, the Key points, the Topic and the Tags, your Highlights and your Notes. It shows the best matches first, opened Items included, and says where it found your words. When no Item holds all of them, or you mistype one, it shows the Items that come close. Press Ctrl+K, or Cmd+K on a Mac, to search from any page.

The library opens with all your Items, and its other view, To read, shows those you have not opened yet. Filter by Source, Topic and Tag, and order the list by newest saved, oldest saved or newest posted. An Item opens as a full page, and Back returns you to your place in the list.

### Highlights and Notes

In the Reader, select a passage from the post text or a comment to keep it as a Highlight, with a short note on it when you have one. Write one Note on any Item. The Highlights page lists every Highlight and Note, newest first, and each one links back to its place in the Reader.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/highlights-dark.webp">
  <img src="docs/assets/highlights-light.webp" alt="The Highlights page: two Highlights and two Notes, each under the title of its Item.">
</picture>

### See what belongs together

The agent picks up to five Related Items for each new Item and gives a one-line reason for each. The name of a Topic opens the library filtered by that Topic. At most once a day, the agent files Items under fewer and clearer Topics and Tags, and you can undo that for 7 days.

### Choose a look

Settings has 4 Styles. Each has its own layout, type and colours.

| Style | What it looks like |
| --- | --- |
| Marker (default) | Heavy slab serif titles and pen strokes in the colour of the Topic |
| Desk | Paper cards on a grey desk |
| Field | Bold sans serif titles under a dark green band |
| Gallery | The first Item of the list, or the one you point at, on a dark wall beside a list of titles |

<img src="docs/assets/styles.webp" alt="The library in Light in four Styles. From the top left: Marker, Desk, Field and Gallery.">

The 4 Themes are Light, Dark, Sepia and System, which follows your device. You can also set the text size, the text width and the card images. Every page fits a phone, where Library and Highlights stand in a bar at the bottom.

<img src="docs/assets/phone.webp" alt="Three phone screens: the library in Marker with Light, an article in Field with Dark, and the Items of the Topic Home servers in Gallery with Sepia.">

## Ways to save a link

- Paste a link into the box at the top of the library. Threadsift opens it first and saves it only when it leads somewhere; the others wait in a list, where you can fix, retry or remove them. Pasting a link you already saved refreshes that Item.
- Paste many links at once into the same box, or choose or drop a file of links there, such as the bookmarks that a browser exports or Reddit's `saved_posts.csv`.
- Share a link from your phone. You can install Threadsift as a web app, and the Android Share menu sends the link into the same Paste.
- Save a web page from your own browser tab with the Extension, also one that needs your sign-in. The Extension works in desktop Chrome and Firefox. In a Reddit tab it saves only the link, because Threadsift reads no Reddit text. A Reddit Item holds the title and the link, shows the post in Reddit's own box, and takes the text when you paste it yourself.
- Let a script or an agent search, read, add, correct and delete Items with the HTTP API and an agent token you create in Settings. Give your agent [the API guide](skills/threadsift-api/SKILL.md), which is a skill file. `/api/v1/openapi.json` on your Instance describes each call.
- Send X links to your Threadsift bot. The bot reads each post, its replies, its photos and the posts it quotes, and saves them back to Threadsift. The [Threadsift bot guide](bot/README.md) says how to install the bot, and the Bot setup page of the app walks through it.

## Bring your own AI

Pick a Provider in Settings to run the agent. In a container, choose Claude Code, Codex or Grok Bot, each with your own account. On Cloudflare, Grok Bot is the only Provider, because Claude Code and Codex are programs that a Worker cannot run. Settings takes no API key of an AI service. See [how to set up a Provider](docs/guides/providers.md).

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
7. [Connect Grok Bot](docs/guides/providers.md#connect-grok-bot), the only Provider on Cloudflare. Without it Threadsift saves links but writes no Digests.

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
   podman run --detach --restart=always --name threadsift --pull=newer --publish 127.0.0.1:8080:8080 --volume threadsift-data:/data --env-file "$HOME/threadsift.env" ghcr.io/kyanitehq/threadsift:main
   ```

3. Read the setup code:

   ```sh
   podman logs threadsift
   ```

   Until you set up the owner, the Instance logs a new `Setup code: <code>` line each time it starts. Only the newest code works. If the line is not there yet, run the command again after a few seconds.

4. Open http://127.0.0.1:8080 in your browser. Enter the setup code, save the owner key, tick **This key is saved** and choose **Continue** to activate it. If the sign-in page comes back, as it can in Safari, [use an `https` address on the same computer](docs/guides/self-hosting.md#use-an-https-address-on-the-same-computer).
5. Install Claude Code or Codex in the container, or connect Grok Bot, with the [Provider setup guide](docs/guides/providers.md). Then open Settings, then AI Provider, and choose it. Press **Save**, then press **Verify**. Verify writes one small real Digest without adding an Item.
6. Paste your first link.

The container starts again by itself when it stops because of an error. After a restart of the computer, start it with `podman start threadsift`.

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
