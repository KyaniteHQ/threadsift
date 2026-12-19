# Extension and Threadsift bot

The Extension and the Threadsift bot are two clients of the Instance's HTTP API. Neither has a private interface, because the OpenAPI document is the contract of both.

## The Extension

- The Firefox manifest sets a minimum Firefox version of 140. That is the first version with Firefox's built-in consent screen for the data the manifest declares ([Mozilla's guide](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/)).
- The manifest has no `gecko_android` key, because that key lists an extension for Firefox for Android ([MDN](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings)).
- The workspace catalog pins Defuddle to the version the Instance uses, so the browser and the Instance read a page alike.

### Permissions

- The settings page calls `permissions.request` first in the Save click, with nothing awaited before it, because only that call needs a user gesture.
- `webRequest` is a fixed permission, not an optional one. Chromium 156 delivered no `webRequest` event to a worker that was already running when the permission was granted, nor to the settings page, until the worker started again (headed run on 2026-11-27, the grant clicked with `xdotool`). Neither browser prompts for it: Chrome lists no warning for it ([Chrome permissions list](https://developer.chrome.com/docs/extensions/reference/permissions-list)), and Firefox has no permission message for it ([`extensionPermissions.ftl`](https://github.com/mozilla-firefox/firefox/blob/7e1febaf8b087ea08a5099e86ab66dce697d01f3/toolkit/locales/en-US/toolkit/global/extensionPermissions.ftl)). So an update that adds it asks nothing.
- The host reconcile does not run on a worker start or on `permissions.onAdded`. A grant wakes a stopped worker before the page's message arrives, so a reconcile there would remove the host just granted.
- A Save cut short between the grant and the page's message leaves its new host granted until the next browser start or extension update.
- Firefox match patterns carry no port ([MDN, Match patterns](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Match_patterns)), and a Chrome pattern without a port matches every port ([Chrome, Match patterns](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns)). So one grant covers every port of the Instance's host, and the relay script also runs on the pages of the other ports. The token and the worker's `relay` connection still follow the exact Instance origin.
- In Firefox, `browsingActivity` is an optional data collection permission that Fill asks for, because only Fill sends the address of each Reddit page a tab loads to the Instance ([Fill when a Reddit tab loads a thread](#fill-when-a-reddit-tab-loads-a-thread)). An install that never turns Fill on is never asked for it.

### Package for the stores

- WXT writes a pre-release version such as `1.0.0-rc.1` as manifest version `1.0.0`.
- The WXT config turns off WXT's own sources zip. That zip holds only the Extension's folder, while the Extension imports the core contract modules and takes its dependency versions from the workspace catalog.
- The package command builds in a scrubbed environment, so no `VITE_` or `WXT_` variable of the developer's shell changes a store build.
- Chrome publishes no lint tool, so Playwright's Chromium loads the unpacked Chrome zip instead. Playwright starts Chromium with `--no-sandbox` unless a caller asks for the sandbox, so the check needs no user namespaces on a CI runner.
- The package command's Chromium runs turn every host name lookup into a failure, except the loopback article's name in the Save run (`--host-resolver-rules` with `MAP * ^NOTFOUND`, [`mapped_host_resolver.cc`](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.4/net/dns/mapped_host_resolver.cc)). Without the rule, Playwright's Chromium 156 called accounts.google.com, www.google.com and update.googleapis.com when it started (a run with `--log-net-log=<file>` on 2026-12-13).
- With the rule, every TCP connection of both runs goes to 127.0.0.1. One call still names another address: Chromium's IPv6 reachability check connects a UDP socket to 2001:4860:4860::8888 port 443 to learn which local address it would use, and sends nothing on it ([`StartGloballyReachableCheck`](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.4/net/dns/host_resolver_manager.cc)). A host resolution starts the check. No supported switch turns it off while it keeps the feature list that Playwright passes to Chromium, and the `dns_over_https.mode` preference in `Local State` did not turn it off in a run. The package check cannot run in a network namespace instead, because the hosted runner may not allow one. Repeat with `strace -f -e trace=socket,connect,sendto,sendmsg -o <file>` around the two runs. On 2026-12-13 that trace showed only TCP connections to 127.0.0.1 and that UDP connect, which a host without an IPv6 route refused with `ENETUNREACH`. On a host with an IPv6 route the connect succeeds, and Chromium still sends no packet on the socket.
- Firefox Add-ons has no field per permission and advises giving the reasons in the add-on's description ([Request the right permissions](https://extensionworkshop.com/documentation/develop/request-the-right-permissions/)). So the Firefox reasons follow the description in the [store listing texts](../../extension/store-listing.md).

### Extension release

- The Extension's version is committed, because the Firefox reviewer rebuilds from the source archive and must get the same files.
- A release candidate never reaches a store. WXT writes `1.0.0-rc.1` as `1.0.0`, and Chrome refuses a later upload whose version did not rise.

### Token and calls

- The stored token never reaches a new host. A Save for another address needs that address's token.
- Every call ends after 25 s (`INSTANCE_CALL_DEADLINE_MS`), under the 30 s after which Chrome may stop a worker whose `fetch()` has no response yet.

### Why a call failed

- `fetch` throws the same `TypeError: Failed to fetch` for every network failure, so the worker reads the cause from `webRequest` events ([Chrome `webRequest`](https://developer.chrome.com/docs/extensions/reference/api/webRequest), [MDN `webRequest.onErrorOccurred`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webRequest/onErrorOccurred)).
- Chromium 156 sends the error event after the `fetch` rejection, a fraction of a millisecond later in a run on 2026-11-27. So the worker waits for it at most 1 s (`ERROR_EVENT_WAIT_MS`).
- Firefox reports every failure of its security library, a refused certificate and a failed TLS handshake alike, with that library's localized message, and every other failure with an `NS_` error name ([`ChannelWrapper::GetErrorString`](https://github.com/mozilla-firefox/firefox/blob/7e1febaf8b087ea08a5099e86ab66dce697d01f3/toolkit/components/extensions/webrequest/ChannelWrapper.cpp#L1164)). So a Firefox text that does not start with `NS_` means no secure connection, and the texts for that cause name a secure connection, not only the certificate.
- Both browsers' docs say the error text can change between releases.

### Why the Instance refused a call

- The Extension reads a refusal from its `code` and `scope`, never from its `error` sentence, so rewording a sentence changes no state. A `code` or `scope` it does not know reads as absent, so an Instance newer than the Extension can add a refusal kind without breaking it.
- An Instance older than the Extension sends no `code` or `scope`. A Save then shows the generic failure for a refused host and for a 409, and `scope-refused` for a 403 that lacks `delete`. The address check says the address is not an Instance where the token is unknown or lacks `read`, and where the Instance has no `GET /api/scopes`.

### Save a page

- The worker compares the captured address with the address the Save started on without `parseLink`. The `normalizedUrl` of an Item drops `www.` and folds every address of one Reddit post into one, and those addresses can serve another document.
- The capture sets each image's `src` to the `currentSrc` the browser selected and drops `srcset`, because Defuddle's Markdown otherwise takes the largest `srcset` width.
- Shadow DOM and iframe content are not captured.
- Opening the popup saves the page again, so a stored last result would have nothing to show.
- `page-blocked` keeps Try again, because the Extension cannot tell a page the browser protects from a capture that failed once.
- WXT 0.21 takes the toolbar button's title from the popup's `<title>` over the one the manifest config sets. So the build writes both pages' titles from the text module, and the HTML files hold none.

### Save a Reddit thread

- The worker requests each hidden reply by its permalink, `/comments/<post>/_/<id>.json`, because `/api/morechildren` answered 403 to the signed-in session.
- Reddit allows 100 requests per window of about 600 s, inferred from the `x-ratelimit-reset` values, and refuses the 101st with HTTP 429.
- The measured 677-comment thread needed 67 permalink requests ([Decisions and evidence](decisions-and-evidence.md), Reddit).
- The worker console logs `tab-read-failed` with the error's class name only, because the browser's rejection text can carry the tab's address.
- `readInTab` reads the response body with a stream reader, because Firefox throws `Permission denied to access property "flush"` at `new TransformStream` in the isolated script world.
- For a Reddit page fallback, the capture takes the title from Defuddle's Reddit extractor, because the page's `<title>` ends in the community name (unverified, see [Open items and unverified claims](open-items-and-unverified-claims.md)).

### Connect Reddit

- Connect and Disconnect run one at a time in a queue of their own, whichever page asks. So a Disconnect from one page cannot overlap a Reconnect from another and leave the Instance and the `cookies` permission disagreeing.
- The settings page shows a failed read apart from a failed Connect or Disconnect. A read changes nothing, while a write without a usable answer may have landed.
- A cookie in a container tab or a private window has its own store and counts as `signed-out`.
- Both browsers return the `HttpOnly` cookie to `cookies.getAll`. Chrome throws on the `firstPartyDomain` property, and Firefox needs it only with `privacy.firstparty.isolate` on.
- A new reply state needs both sides. An older Instance can time out on a reply it does not recognize, and an older Extension reports a generic failure.
- The answers of the Reddit account routes carry `secretReady` (`redditAccountAnswer`) only for an Extension built before `readPath`. That Extension takes no answer without the field, and it would read a Disconnect that removed the account as failed and keep its `cookies` permission. It knows the state `no-sealing-key` as `missing`, so on an Instance with no sealing key it still reports a generic failure. Nothing else reads the field.
- Withholding the Reddit host on the browser's extension page while the Extension is disabled sends no `permissions.onRemoved`. So the worker settles Fill at every start.

#### The Instance's Settings relay

- The worker accepts the `save`, `config`, `settings` and `reddit` ports only from the Extension's own pages, because the Fill and relay content scripts pass the `sender.id` check too.
- The relay script carries no zod, because a bundled zod adds a `DANGEROUS_EVAL` warning to `web-ext lint`. The relay contract module imports zod, so the relay script imports only its functions that do not call zod, and the bundler leaves zod out.

### Fill when a Reddit tab loads a thread

- `fill.js` is an unlisted script, not a WXT `registration: "runtime"` content script. WXT 0.21.5 adds the `matches` of such a script to the manifest's `host_permissions`, which would grant Reddit at install.
- The script's match covers the whole site, because a feed does not match a thread pattern and no script would be there to see the navigation.
- The browser clears registered scripts when the extension updates, so the worker registers them again at every start.
- The worker takes the tab's address from `sender.tab.url`, because `sender.url` keeps the address the document loaded with.
- Fill has no page fallback, because a page leaves no thread header and the Item would fill again at every visit.
- Known limits: a tab that was open before Turn on needs a reload. A revoke of `browsingActivity` alone leaves the Reddit host granted until the next reconcile. The cancel of Turn off can queue behind a read in the tab, so at most one request per running fill can still leave after Turn off, and the worker drops its answer.

## The Threadsift bot

### Files

- The bot loads the skill `threadsift` on every webhook wake, and on another chat turn only when its description matches, so the skill stays short.
- **The template carries the setup skill only.** On 2026-12-06 a bot added from a template that carried the skill `threadsift` failed both test tasks of the Bot setup page: the send answered 200, the webhook routine showed "Last run failed", and the page timed out. The connection test of Settings passed, because its run ends before the skill is used. Verified by a run: the same text saved as `threadsift-bot`, with both routine prompts naming it, passed the next test task. Stated by the Bot only: the runs could not load the skill `threadsift`, and its library refused to save a skill under that name because the template's skill holds it. The run changed the skill's name and where it was saved at once, so it does not show which of the two mattered, and no document names a reserved skill name. The vendor documents one private skill library shared by all of the owner's Bots, and a saved skill must be enabled for the current Bot under Connect apps ([Grok Bot skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations)). So the template carries `threadsift-setup`, a skill with a name of its own, and setup saves the full skill from the release as `threadsift`. A second copy under another name was rejected, because it would drift from the copy that every update rewrites. On 2026-12-07 a Bot added from the published template of `bot-v19`, whose `threadsift-setup` copy had been deleted from the exporting Bot's library after the publish, loaded the setup skill, finished setup through the Bot setup page and passed Send test task. So its webhook routine run loaded the saved skill, and the Test of Settings passed.
- The setup skill never follows the installed update guide. An older guide acknowledges a staged skill without waiting for the save, and its `update` with no word moves the shared files back to an older release the Instance expects.
- The bot's home folder is shared by all of the owner's Bots.
- The setup skill is in neither `SHA256SUMS` nor `RELEASE.sha256`, because the seven names of a release are fixed in every installed script ([Self-update](#self-update)). Only a template carries it.
- The exporting Bot's library must hold the saved setup skill while the template is exported, because the template tool refuses a getting-started skill that is not saved there ([Publish the template](../../bot/README.md#publish-the-template)).
- A template has one profile field, which the host uses for the marketplace card, the share page and the imported bot's profile.
- **The template carries no routine.** A template can carry a routine, but an import keeps only what the export packs. On 2026-11-26 the template details of a shared Bot listed its webhook routine with the routine's instruction. Each routine was judged on two points on the published template. Point 1: the routine arrives as setup would make it, with its trigger, its schedule and its paused state. Point 2: each installed copy gets a webhook address and a sender key of its own. Both routines failed point 1, so setup creates both.
  - **Run of 2026-12-06.** Template version 14 carried both routines and was installed twice on a separate account. Both installs created both routines on their own before any message, and the installed bot started by itself when it was added and asked for the Instance address. Stated by the Bot only: the export takes only a routine's id, its prose content with private details removed, a required description and an optional name, and packs its name, slug, description and content. The installs confirm that the trigger and the schedule come from that content.
  - **`threadsift-webhook`, point 1: fail.** It arrived with the trigger "When a webhook fires" but paused, while the exporting bot's routine is on. **Point 2: pass.** The two installs' webhook addresses differ, their sender keys differ, and none equals the exporting bot's (the sha256 of each of the 6 values compared).
  - **`threadsift-bookmarks`, point 1: fail.** It arrived paused, but with the exporting bot's own schedule, weekdays around 9:00 AM, 1:00 PM and 6:00 PM, and not `0 */3 * * *`. The packed content held the exporting routine's trigger as text, "Fires on: cron CRON_TZ=Europe/Istanbul 0 9,13,18 * * 1-5", with "Ask the importing user for: Timezone", and the description's "every 3 hours" set nothing. Point 2 does not apply, because the routine has no webhook address.
  - A bot added from a template that lists routines creates them itself when it is added, all paused, with each trigger written in the routine's content. A template that carried a routine would therefore need setup to resume it, not to create it.
- The skill is not listed in `SHA256SUMS`, because the skill pins the hash of `SHA256SUMS` and each would then depend on the other.
- `SHA256SUMS` lists only the three files that the bootstrap line installs, because the bootstrap line and the update instructions of every bot before bot-v14 check every file it lists.

### Webhook tasks

- The webhook body comes from outside, so no value of it becomes a shell word. The agent writes the body with a heredoc whose delimiter is a fresh word from `mark` in single quotes. A heredoc whose delimiter is unquoted or not fresh runs the text as shell before the script starts, so the quoting and the fresh word are the only guard.
- A takeover by a resend with a new credential stores `token` last, so a run stopped halfway leaves the old credential and the next resend asks the Instance again.
- `TASK_LOCK_WAIT` (20 s) is a guess, because no run has measured how long a Grok Bot shell call may take ([Open items](open-items-and-unverified-claims.md#grok-bot-task-runs)).

### The script

- The script still tells a 403 for the read, delete and install-report scopes by the `error` sentence, because reading `scope` needs a new bot release. The sentences stay as they are.
- `save` prints no host, because Grok hides any tool output that holds the value of a stored secret, and `THREADSIFT_URL` is one.
- `THREADSIFT_URL` stays a secret card, because a card is how the bot's shell receives a value. It is a public address, because the bot runs in Grok's cloud and reaches the Instance only from there. Setup asks the owner to type the address in chat too, because a card's value is for the script only.
- The Grok Bot's shell tool hands a command to `bash -c` on a file descriptor, so no heredoc body shows in a process command line there. A runner that passes the command in argv would expose the event body for the length of the call. The size limit of one shell call is measured in [the bot README](../../bot/README.md).

### Release

- A change lands on `main` before the owner pushes its `bot-v` tag. So the gate's `check` needs no tag on `origin`, and a 404 for a release's files means the tag is not pushed yet.
- Bots fetch a release by its tag from raw.githubusercontent.com, so no GitHub Release object is needed.
- The bot keeps its own `bot-v<N>` numbering and its own release, apart from the app's `v` tags, because a bot installs only a release whose tag is `bot-v<N>`. A bot from bot-v14 on takes the tag the Instance names, which its script accepts only in that form, and an older bot looks for a new release only among the `bot-v` tags, so a shared tag would reach neither.
- The Instance's `BotReleaseSchema` owns the `bot-v<N>` grammar. The bot script keeps its own copy in `TAG`, because an installed bot runs the script with nothing else of the repository, so the copy cannot change without a new bot release. `tools/bot-release.sh` reads the pattern from `TAG`, and the release test checks that the script and the schema accept the same tags.

### Self-update

- The bot never moves itself back to an older release. "update threadsift" never installs a release before bot-v14, the first one with the updater, because an older script would never ask the Instance again.
- A POST that times out after the Bot received it can deliver twice, so the bot's update check is idempotent.
- `UPDATE_DEADLINE` (120 s) is a guess.
- The seven released names are fixed in every installed script. A release that adds or renames a released file therefore needs a bridge release first that keeps the old list.
- A routine run may not rewrite a skill. In a run on 2026-11-26, a routine run that tried to save the bot's own skill was refused all 5 times, with the answer that the bot's own skills are saved from its main conversation. So the install stages the release's skill, and the owner's next chat turn that loads the skill saves it. Until then a release's script runs under the skill of the release before it, so a script keeps every command and word of the previous release's skill.
- The update never edits a routine, because a routine run may not delete one and no run has shown that it may change one's text.
- Bot setup's Create token records the id of the token it makes in `threadsift_bot.token_id`, and `PUT /api/bot/install` accepts a report only from that token. Another `add` token, the Extension's included, gets 403, so it cannot hide a behind or refused bot or stop the release wake with a forged version. Revoking the token clears the id (`ON DELETE SET NULL`), and a token made under Agent tokens in Settings is never accepted unless the update that added `threadsift_bot.token_id` bound it by its name. Create token binds the new token in the batch that stores it, and the earlier token stays valid for every other call. The token list marks the bound token `botInstall`, so a client finds it by that mark and never by its name. Without a bound token, no report is accepted, the bot's `update` answers `forbidden`, and it learns no expected release.
- **Upgrading an existing bot.** The update that added `threadsift_bot.token_id` binds the newest live token named "Threadsift bot", the name the earlier Bot setup gave its token, so a bot that holds that token keeps reporting with no step. A token made under Agent tokens in Settings is bound the same way when the owner gave it that name, and with several tokens of that name the newest is bound, which may not be the one the bot holds. A token that the earlier Bot setup made holds `read` and `add`, so a leak of it still reads the library; a token the owner named “Threadsift bot” by hand keeps the scopes the owner gave it, `add` alone included. A bot that holds any other token gets `forbidden` from `update` and stops self-updating, and the owner's steps are in the bot changelog. The script prints the line “only the agent token that Bot setup made reports the install” only for that refusal, because the same 403 also comes from a refused Worker host, a token without `add` and the read-only demo, and the skill sends the owner to Create token only after that line.
- The token that Create token makes holds only `add`, because the bot's shell holds it in `THREADSIFT_AGENT_TOKEN` and a model that obeys injected text can send it anywhere. `search`, `topics`, `check` and `bookmarks-cursor` call `GET` routes, and `verifyPolicies` lets only `GET` and `HEAD` routes name `read`, so a route cannot take `add` instead. Chat search, the Topic list of a Digest and X bookmark sync therefore work only with the box "Let the bot read the library" checked, which adds `read`. Without it those commands print `forbidden` and a line that names the missing scope. `check` answers `ok` for a token that lacks `read`, because a refusal for that reason shows that the address and the token are good.
- A bot before bot-v14 has no `update` command. Its own update instructions install the newest `bot-v` tag once, and from then on it follows the Instance.

### Keeping the files true

The format has no typed link between the bot and the API, so the bot tests are the link.

## Call deadlines

- An `add` of a slow short link can end as failed while the Paste still lands on the Instance. A repeat of the `add` only refreshes the Item.
- The Extension sends the text of a page or a thread, so its request resolves no short link and needs no Paste deadline.
