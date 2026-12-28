# Extension and Threadsift bot

Both are plain clients of the OpenAPI contract, and an installed copy changes only when it is updated. Until v1.0.0 no route, field or command stays for an older copy: a change that breaks one updates the owner's Extension and Grok Bot in the same step. The Extension reads the `code` and `scope` of a refusal, never its sentence. The bot script still matches the sentences of three 403 answers (`refused_with`), so those sentences must not change.

## The Extension

### Permissions

- `permissions.request` is the first await of the Save click, because the browser accepts it only inside the user's gesture.
- `webRequest` is a fixed permission, because a late grant delivers no events to a worker that already runs.
- `fill.js` is an unlisted script. As a WXT runtime content script it would ask for Reddit access at install.

### Secrets

- The Reddit session cookie goes only to the Instance, and the stored token never goes to a new host.
- The Extension's ports check the page address and the frame, because a content script passes a check of `sender.id` alone.

### Packages

- The relay content script imports no zod, because zod adds a warning to the store's lint.
- The build writes non-ASCII characters as escapes (`charset`), because Chrome refuses to inject a script file that holds the raw character U+FFFF, and the bundler can fold one out of a dependency's regular expression.
- A release candidate never reaches a store: WXT writes `1.0.0-rc.1` as `1.0.0`, and Chrome then refuses the real 1.0.0, because a version must rise.
- The version is committed, so a Firefox reviewer builds the same files from the source.

### Reddit

Reddit allows about 100 requests in 600 seconds. Read hidden replies by permalink, because `/api/morechildren` answers 403 even to a signed-in browser.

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

### Hostile text

- Webhook text is untrusted. The script's heredoc uses a fresh, quoted delimiter from `mark`, and nothing else stops the shell from running that text.
- The token that Bot setup makes holds `add` only, plus `read` when the owner checks the box, because the bot's model reads other people's text beside a shell that holds the token.
- Only that token's report of the installed release is accepted, so another token cannot hide an outdated bot.
