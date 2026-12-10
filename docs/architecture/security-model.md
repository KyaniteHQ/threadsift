# Security model

This page is the threat model of one Instance on either install target: the assets it treats as critical, the attackers it defends against and the limits the owner accepts. A security review ranks its findings against this page. Each control is described where it is built, and this page links there.

## What an Instance protects

1. **The library and its Export.** Saved links, post text, comments, images, Highlights, Notes, Digests and the wiki show what the owner reads. An Export holds every library record and file.
2. **Credentials and the owner's authority.** The owner key, the session cookie, the setup code and the reset code, agent tokens, task callback credentials, the secrets saved in the database, and the secret key of the Instance, which seals those secrets. On the container, also the sign-in state of the CLIs, which the operator keeps on the host.
3. **The host and its private network.** A fetch that the Instance makes for a pasted link must not reach a service on the host or on its private network.
4. **Job capacity and the Provider's spend.** Each new Item costs fetch work and one Digest call.

## Who can reach an Instance

- **A demo visitor** reads the public library, which includes Notes, Highlights, file paths in the Log and saved Item addresses. The owner accepts that exposure in demo mode.
- **Anyone on the network, the owner's session, an agent token and a task callback credential** reach what their route class allows ([Access](access-owner-login-agent-tokens-mcp.md)). `SCOPES` lists the scopes of an agent token.
- **A site, a redirect or an integration** has no route under its own identity. Its content, metadata and images enter the library, and later the model's input, when an allowed caller saves or imports a link.
- **The operator** holds the start-up configuration, the secrets, the stored data and the plug-ins of the Instance.
- **The upstream release pipeline** makes the published image and the release that an Instance installs.

## Where content and credentials cross a boundary

- **Saved content reaches the owner's browser.** Post text and comments come from other people, and a Digest is model output that they drive. All of it stays untrusted after it is stored ([Web app](web-app.md#caching-and-headers)). Item notes in an Export or Vault mirror escape raw HTML and Obsidian embeds in saved Markdown.
- **A link makes the Instance fetch.** A Paste, an Import, an Extension save and each redirect send the Instance to an address that someone else chose. Every built-in fetch of such an address goes through one guard ([Fetchers](fetchers.md#private-addresses)). On Cloudflare the guard checks literal addresses and `localhost` only, because a deployed Worker cannot reach the owner's network.
- **Some calls go to a fixed host with a credential and skip the guard.** They are the Reddit account's requests, the Provider calls, the send to the Grok Bot, the X API reader's requests and the Vault mirror's GitHub calls.
- **A plug-in is the operator's code.** A module runs with the rights of the Instance, and its own network calls skip the guard ([Fetchers](fetchers.md#plug-ins)).
- **The Extension sends what the owner's browser holds.** It keeps an agent token and sends the page captured in the owner's tab, so text that only the signed-in owner can see enters the library and the Provider's input ([Fetchers](fetchers.md#supplied-page)). Connect Reddit reads the browser's Reddit session cookie and sends it to the Instance ([Extension and Threadsift bot](extension-and-threadsift-bot.md#connect-reddit)).
- **Saved content reaches the Provider.** On the container the owner may point an OpenAI-compatible Provider at a private address ([AI tasks and Providers](ai-tasks-and-providers.md#providers-and-executors)). The container runs the Claude Code and Codex CLIs with no tools and a reduced environment, and Codex in a read-only sandbox, because every Digest call reads other people's posts ([AI tasks and Providers](ai-tasks-and-providers.md#cli-executors)).
- **A pasted X link reaches xAI or X.** The X API reader can spend the owner's X credit under the spend limits. The Grok CLI is an agent with web tools, so a hostile post or reply can steer it ([Fetchers](fetchers.md#the-isolation-rule)).
- **Secrets rest sealed.** A copy of the database alone does not open the saved secrets. Someone who can write the database cannot move a sealed value to another column, and cannot point the Provider key or the Grok Bot key at another address, because each seal binds its column and, for those two keys, the address. The binding holds for a value already sealed with it. While the re-seal stays in the code, a writer can plant a `v1` value, which has no binding, and the next start seals it where it sits ([Access](access-owner-login-agent-tokens-mcp.md#secrets-at-rest)).
- **An Export leaves the Instance, and a Restore enters it.** The zip holds all private library content and none of the Instance's credentials. A Restore reads an uploaded zip from outside the Instance ([Export, backup and restore](export-backup-and-restore.md)).
- **The Vault mirror writes outside the Instance,** into a local folder on the container or a GitHub repository whose visibility the owner sets. It never imports the destination back ([Vault mirror](vault-mirror.md)).
- **The upstream pipeline publishes, and the operator deploys** ([CI, releases and rollback](ci-releases-and-rollback.md)).

## The scope of a security review

A security review ranks a finding higher when it touches a critical asset and an attacker in scope reaches it.

- **Critical.** The library and its Export, the credentials and the owner's authority, and the host and its private network. The fourth asset, job capacity and the Provider's spend, is protected but not critical.
- **Attackers in scope.** An anonymous caller on the network (public reading is intentional in demo mode), a caller who uses a stolen agent token or task callback credential, a caller who holds a stolen owner session or the owner key, a hostile site, redirect or author of saved content, and a compromised integration. A compromised upstream release pipeline and a hostile or compromised operator are in scope too. The app cannot stop an operator who holds the secrets, the stored data and the host, so a review reports what such an operator or a bad release can do and names the findings that have no fix inside the app.
- **Accepted risk.** The owner accepts the limits under [Known limits](#known-limits) and no other risk.

## Known limits

Other sections record these limits, and the owner accepts each one.

- An owner key can be phished. Setup, sign-in and reset have no failure lock, so an operator who chooses a guessable code gives up protection against online guessing. [Access](access-owner-login-agent-tokens-mcp.md#owner-login-and-sessions).
- A plug-in runs without isolation ([Fetchers](fetchers.md#deadline)).
- A public address that NAT or a floating address routes back to the host stays reachable when no interface visible to the container holds it ([Fetchers](fetchers.md#private-addresses)).
- The Worker cannot check the address that a public name resolves to, and the local Worker has no name check ([Open items and unverified claims](open-items-and-unverified-claims.md#fetching-links)).
- Deleting an Item frees its place, so the Daily budget does not bound how many new Items a token with both `add` and `delete` can save in a day. Settings counts only the Items that token added today and that still exist. Refreshes do not count. Requests of one token at the same moment cannot pass it together, because each Item insert checks the count and refuses a token that no longer exists ([Access](access-owner-login-agent-tokens-mcp.md#daily-budget)).
- On the container, someone with a stolen owner session can direct the OpenAI-compatible Provider, its model list and Verify to services the container can reach on the host or its private network. See [AI tasks and Providers](ai-tasks-and-providers.md#providers-and-executors).
- The container image enables daily Grok CLI update checks. When an update is available, the app relies on the CLI’s updater and TLS for its origin and runs the downloaded release as the app’s user with access to the data volume. Set `THREADSIFT_GROK_AUTO_UPDATE=false` to turn off these checks. See [the Grok CLI update](fetchers.md#the-update).
- A hostile post or reply can make the Grok CLI open a public page, which sends public post text and the Grok account's saved rules to a page that the attacker chose. A Grok account kept for the Instance limits what leaves ([Fetchers](fetchers.md#the-isolation-rule)).
- The Threadsift bot's model reads other people's text (task input, X posts and replies, saved links) in the same run as a shell that holds `THREADSIFT_AGENT_TOKEN` and the open task's callback credential. The skill's rule that this text is data is a request to the model, and nothing in the Instance or the script enforces it. A Grok Bot shell reaches any internet host unless an enterprise team policy limits it ("Teams without a policy default to allow-all", [Grok Bot security](https://docs.grok.com/grok-bot/security)), and the script cannot tell a run that handles a task from any other run, so it cannot refuse a command by run. A model that obeys injected text can therefore send both secrets out, and the owner's connected X plugin is held back only by the skill's prose. The Instance limits the damage: the token that Bot setup makes holds `add` only, so a leaked token saves Items within its Daily budget and reads no post text, comment, Summary, Highlight or Note, and the callback credential answers one task. One answer still reads: `POST /api/items` for a link the library already holds answers 200 with the Item's list fields (its title, Digest title and Topic, author, community, Source, saved time, Read state, Reading progress, stars, comment count, image and fetch state), so a leaked token can tell whether a link is saved and read those fields. The Extension and the bot script read only `url` and `item.id` from that answer. A receipt without the other fields for a token without `read` would need a second answer shape chosen by scope, which the route does not have. An owner who checks "Let the bot read the library" accepts that a leaked token reads the whole library.
- The limit of 6 reply searches in the Grok CLI's prompt is a request to the model. The deadline and the 2 slots bound a run ([Fetchers](fetchers.md#grok-cli)).

## What this page does not settle

- **Exposure.** Whether an Instance sits behind a reverse proxy or a tunnel, and how that one is configured, is the operator's choice and outside the repository.
- **Enabled integrations.** Which Provider, which X reader and whether the Vault mirror is on differ for each Instance.
- **The hosted product.** It is not built. This page describes one owner on one Instance.
