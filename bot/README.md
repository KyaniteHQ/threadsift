# The Threadsift bot

The Threadsift bot is a Grok Bot for one Threadsift Instance. It answers tasks Threadsift sends (reading an X link with its replies, the posts it quotes and its photos, writing a Digest), saves links you drop in chat, searches your library when asked, and can sync new X bookmarks.

The folder holds two skills: the skill `threadsift`, which carries the rules of the bot (what it never does, its voice, what its memory holds), and the setup skill `threadsift-setup`, the only skill the template carries. It also holds the profile (`profile.md`, one description, because a template has one profile field), the setup and update guides the bot follows, two routine prompts and the script (`scripts/threadsift.sh`) that makes every call to the Instance.

To install, open the template address below, import the template in Grok Bot and say "set up threadsift" in the new Bot's chat. `setup.md` is the procedure the bot follows. It asks for the Instance address in chat, because the bot keeps that public address as a memory to link your saved Items. It asks for an agent token through masked secret cards, so the token never appears in chat. Create the token with Create token in step 2 of the Bot setup page. It gets the Add scope and, with the box checked, Read too. Only that token can report the bot's install, so a token from Settings leaves the bot's release report refused. The template carries the setup skill and no other skill.

On 2026-12-06 a Bot added from a template that carried the skill `threadsift` failed both test tasks of the Bot setup page (its routine showed "Last run failed") while the connection test of Settings passed. The next test task passed after the same text was saved as another skill and both routine prompts named it. The Bot said its runs could not load the skill and that its library refuses a saved skill under the name the template's skill holds. That is the Bot's own explanation, not a verified rule.

The skill library is shared by all of the owner's Bots, and the vendor documents that a Bot may need a saved skill enabled for it. So the setup skill checks every file of the pinned release in a private folder before it replaces any installed file, saves the skill `threadsift` from it in the library, and then follows `setup.md`. Both check that `threadsift` is saved and enabled for this Bot, and `setup.md` does so before it creates a routine. The template carries no routine, because neither routine passed the import check of 2026-12-06. The import paused the webhook routine and gave the bookmarks routine the exporting Bot's schedule ([the bot doc](../docs/architecture/extension-and-threadsift-bot.md#files)). So setup creates `threadsift-webhook` and `threadsift-bookmarks`. Paste the webhook address and key from the `threadsift-webhook` routine's panel into step 3 of the Bot setup page of Threadsift, or into the Grok Bot section of Settings, and press Send test task in step 4 of the page. They are never part of the template.

To upgrade a bot set up before bot-v21, update Threadsift first. A bot that holds the token Bot setup made earlier keeps reporting its release, and that token still holds Read and Add. A bot with any other token (one made under Agent tokens in Settings) gets `forbidden` from `update` and stops self-updating: press Create token in step 2 of Bot setup (check “Let the bot read the library” only for search and bookmark sync), say “set up threadsift” in the bot’s chat to enter the new token, and revoke the old token under Agent tokens in Settings.

The template address:

```text
https://x.ai/bot/oQiF1E7zmx2VTHQTOlyei
```

The bot updates itself to the release your Threadsift Instance expects when it is newer than the bot's, after its next webhook task or bookmark sync, and saves its new skill at your next Threadsift request in its chat. When the Instance expects a newer release than the bot last reported, it sends a webhook task even if bookmark sync is paused. Threadsift Settings shows the bot's version beside the expected one and when the bot last reported, and its Threadsift bot section turns automatic install off; then say "update threadsift" in the bot's chat to install that release. Each update installs a tagged release after every file matches the hashes the Instance names; the template itself does not change, an update changes only a routine's prompt and keeps its trigger, schedule and paused state, and the bot never moves itself back to an older release. A bot installed before bot-v14 has no self-update, so say "update threadsift" once in its chat.

The bot's computer is shared by all your bots, so other bots can see the token and files in `~/threadsift/`.

The bot writes every text it passes to its script by typing it into one shell call, and one call carries at most 20,000 characters. A longer text is written in several calls that the script joins into one file. On 2026-11-25, in a test bot, single shell calls carried numbered lines of plain English text of 1,000, 3,000, 10,000, 20,000 and 40,000 characters, one call per size and a second call of 20,000. Each stored the whole text: `wc -c` gave one more than the characters sent (the final newline of the heredoc) for every size, and the MD5 sums of the 20,000 and 40,000 character files matched the text sent. An earlier test saw a call of about 20,000 characters arrive with no command at all, twice, so the limit is half of the largest size that worked, and the skill starts the file again when a call prints nothing. No size above 40,000 was sent. For an X post, the bot reads at most the first 100 replies, because it types each reply into the answer, though Threadsift itself accepts up to 500 replies.

The bot sends only the post ids of the owner's X bookmarks to the Threadsift Instance, which fetches each thread when the selected X reader is available. The sync routine runs every 3 hours by default and reads at most 2,000 bookmarks per run; the skill's Bookmark sync section holds the stop rules, and "import all my bookmarks" reads the whole list once. Bookmark folders are not imported. The [Providers guide](../docs/guides/providers.md#connect-grok-bot) explains the call limits for reading the threads.

## Publish the template

1. Push the release tag `bot-v<VERSION>` (the number in `bot/VERSION`) and check that `git ls-remote --tags origin bot-v<VERSION>` lists it. The setup skill's bootstrap line fetches `bot/` at that tag, so a template published before the tag sends every importer to a 404. Land the change on `main` first, then push the tag, and push it before the Instance release that expects it: the release workflow runs `tools/bot-release.sh published` and stops when the tag is missing. An Instance that starts before the tag is readable waits: it sends no release wake until the tag's `RELEASE.sha256` matches the hash it expects, so the bot reaches the release on a later minute with no manual step.
2. Take everything the template carries from the tag, never from the working directory, and check that its public copy is readable and equal.
   ```bash
   git show bot-v<VERSION>:bot/skills/threadsift-setup/SKILL.md | sha256sum
   curl -fsS https://raw.githubusercontent.com/KyaniteHQ/threadsift/bot-v<VERSION>/bot/skills/threadsift-setup/SKILL.md | sha256sum
   git show bot-v<VERSION>:bot/skills/threadsift-setup/SKILL.md | awk '/^---$/ { f++; next } f >= 2' | tee body.txt | sha256sum
   wc -c < body.txt
   ```
   The first two hashes must be equal. The last two lines give the body's hash and byte count for step 4. The description is the `description` value of the frontmatter, joined into one line.
3. In a chat with the maintainer's Bot, say "export this bot as a public template". The template tool refuses a getting-started skill that is not saved in the exporting Bot's library ("The getting-started skill must exist as one of this bot's own skills", 2026-12-07), so step 4 saves `threadsift-setup` there, after the body is checked and before the stage. Its saved skill `threadsift` stays as it is.
4. Give it:
   - The profile name `Threadsift` and the description of [the profile file](profile.md), quoted in full in the message.
   - The skill name `threadsift-setup`, its description quoted in full, and its body without the frontmatter, which the bot fetches as below, as the getting-started skill.
   - The X plugin.
   - No routines, no memories, no files, no secrets.
   - No other skill, and in particular not `threadsift`.

   Tell it first to read its library back and to stop when the library already holds a skill named `threadsift-setup`, because the library is shared by all of the owner's Bots and that copy may belong to another one. Find out where such a copy came from before anything deletes it. Then tell it to fetch the body from the raw address of step 2 with the `awk` of step 2 into a file in its shell, print `sha256sum` and `wc -c` of that file, and wait, because a body pasted into the chat gains a blank line at each paragraph break (2026-12-07: 21 extra lines). Compare both with the values of step 2. Only when they are equal, tell it to save `threadsift-setup` in its library from that file, read the library back, and stage the template. A staged template cannot be read back, and the host writes the frontmatter again, so the staged skill is not byte for byte the saved one.
5. Check the review card the bot shows: one skill named `threadsift-setup`, no routine.
6. Publish, then open the template's public address in a fresh session and read the template back: one skill named `threadsift-setup` with the description of step 4. When the address differs from the template address in this file, replace it here and in `THREADSIFT_BOT_TEMPLATE_URL` in the same change, then open the template from step 1 of the Bot setup page and check that it reaches the new template.
7. Tell the bot to delete the `threadsift-setup` copy that step 4 saved, and to read the library back. The template keeps its own copy: on 2026-12-07 a Bot added from a template whose library copy had been deleted after the publish ran the setup skill.
