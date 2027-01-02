# Extension and Threadsift bot

Both are plain clients of the OpenAPI contract, and an installed copy changes only when it is updated. Until v1.0.0 no route, field or command stays for an older copy: a change that breaks one updates the owner's Extension and Grok Bot in the same step. One exception stands until the bot's redesign: `BOT_ADDRESSES` answers the three addresses that the installed bot script calls from their place under `/api/v1`. The Extension reads the `code` and `scope` of a refusal, never its sentence. The bot script still matches the sentences of three 403 answers (`refused_with`), so those sentences must not change.

## The Extension

### Saving

- A save whose answer does not arrive may still have been stored. The popup then asks `GET /api/v1/items?url=` and says that the page was saved only when the Item is no older than the press.
- A browser can stop the background worker during a save. The worker writes the page address to the extension storage while a save runs (`cut-off-saves.ts`), and an address that it did not write itself is a save that was cut off. The popup names it once. A save that reached Threadsift before the cut can be named too, and saving it again adds nothing twice.

### Permissions

- `permissions.request` is the first await of the Save click, because the browser accepts it only inside the user's gesture.
- `webRequest` is a fixed permission, because a late grant delivers no events to a worker that already runs.

### Secrets

- The stored token never goes to a new host.
- The Extension's ports check the page address, because a content script passes a check of `sender.id` alone.

### Packages

- The build writes non-ASCII characters as escapes (`charset`), because Chrome refuses to inject a script file that holds the raw character U+FFFF, and the bundler can fold one out of a dependency's regular expression.
- A release candidate never reaches a store: WXT writes `1.0.0-rc.1` as `1.0.0`, and Chrome then refuses the real 1.0.0, because a version must rise.
- The version is committed, so a Firefox reviewer builds the same files from the source.

## The Threadsift bot

### Files

- The template carries the setup skill only, under its own name (`threadsift-setup`), because a bot could not load the full skill from a template that held it under the name `threadsift`. It carries no routine, because an imported routine arrives paused and can carry the wrong schedule.
- The exporting Bot's library must hold the saved setup skill during the export, or the template tool refuses it.
- `SHA256SUMS` lists only the three files of the bootstrap line, because that line checks every file in the list. The skill pins the hash of `SHA256SUMS`, so `SHA256SUMS` cannot list the skill.

### Release

- The change lands on `main` first, and then the owner pushes the tag `bot-v<N>`.
- Until the new tag is pushed, `test/bot-release.test.ts` fails on a machine whose `origin` uses SSH. It passes in GitHub Actions.
- The seven released file names are fixed in every installed script (`RELEASED`). After adding or renaming one, install the bot again, because an installed script refuses the new list.
- The bot never moves back to an older release.
- A routine run cannot save a skill. It stages the file, and the owner's next chat turn saves it, so for a while a new script runs under the previous release's skill.

### The order of bookmarks

X lists the newest bookmark first, and the later link of a batch stands higher in the library, so `send` turns each page round. It does not turn the order of the pages: an import of several pages stands with the page of the oldest bookmarks on top. To repair that, the script would have to keep the pages and send the last one first, which changes the skill, the counts it prints and what a run that stops leaves behind.

One call on Cloudflare opens at most `OPENING_REQUESTS.cloudflare` links. The rest of a page become Waiting links: since the page is turned round, these are its newest bookmarks. The sweep saves them in the order sent, so a single page ends in X's order after some minutes, and the links of several pages can mix.

### Links that wait

The script has no word for a link that does not open now but may later. `save` then prints `failed`, and `bookmarks-send` counts the link as refused. The link is a Waiting link by then, so nothing is lost and saving it again does no harm. When the owner removes or changes that Waiting link at the same moment, `save` prints `closed`, a word that its skill explains only for tasks.

### Hostile text

- Webhook text is untrusted. The script's heredoc uses a fresh, quoted delimiter from `mark`, and nothing else stops the shell from running that text.
- The token that Bot setup makes holds `add` only, plus `read` when the owner checks the box, because the bot's model reads other people's text beside a shell that holds the token.
- Only that token's report of the installed release is accepted, so another token cannot hide an outdated bot. A report of an older release than the last one changes nothing, because it is late: the bot never moves back. Two reports are taken as they come: one of the expected release, and the first one after Bot setup makes a new token, because a new bot can start from an older template.
