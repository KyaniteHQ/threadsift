# Open items and unverified claims

This page lists what v1 does not fully build, what it has not proven by a real run, and what the gate does not run. "Not verified" means the code handles the case as written and no real run reached it. Such an entry leaves when a run proves it, and the proof goes to the doc that owns the topic. "Not run by the gate" marks a case that no test or smoke repeats, so a later change can break it unseen. Such an entry says why the gate cannot run the case or what a repeatable run needs. When a run by hand showed the case, the entry names that run. The entry leaves when the gate runs the case, and a run by hand does not remove it. A case that needs a vendor to answer on demand, a clock to pass or a failure to happen stays here with the run that would settle it, because [Testing](../testing.md) allows no fakes, stubs or test-only seams.

Contents:

- [Deploy and update on Cloudflare](#deploy-and-update-on-cloudflare)
- [Vault mirror](#vault-mirror)
- [Fetching links](#fetching-links)
- [Reddit account, fill and Extension](#reddit-account-fill-and-extension)
- [X reader](#x-reader)
- [Ingest pipeline on the Worker](#ingest-pipeline-on-the-worker)
- [Providers](#providers)
- [Grok Bot task runs](#grok-bot-task-runs)
- [Digests, Kept comments and races](#digests-kept-comments-and-races)
- [Access, HTTP and screens](#access-http-and-screens)
- [Export and Restore](#export-and-restore)
- [Threadsift bot, Share target and bot script](#threadsift-bot-share-target-and-bot-script)
- [Claims in other docs](#claims-in-other-docs)
- [Product](#product)

## Deploy and update on Cloudflare

The deploy button deployed `release` on Workers Paid (2026-11-19), and `pnpm run deploy` deployed `main` into a Workers Paid account (2026-11-18). [Cloudflare deploy button](cloudflare-deploy-button.md) has the details.

Not verified:

- Automatic [Worker rollback](ci-releases-and-rollback.md#rollback) on Cloudflare. A hosted run must restore the recorded version after a failed session check, confirm HTTP 200 and still fail the job. A run that applied a migration must skip recovery.
- Why the deploy button omitted workflow files from the private copy.
- A working preview build. The [self-hosting guide](../guides/self-hosting.md) turns off preview builds because the update pull request's preview failed.
- The update workflow when the copy's token lacks Contents, Workflows or Pull requests write access. Each refusal needs a token that lacks that one permission.
- `pnpm run deploy` into an empty Workers Paid account, and the setup page opening on that plan.
- That a client disconnect aborts `request.signal` on a deployed Worker, with a compatibility date of 2026-11-17 or later. No route is verified: AI Verify, Grok Bot Test, the GitHub, Vault mirror and Reddit account Verify, and the close of an MCP request's transport. On 2026-11-24, in two `wrangler dev --local` runs (wrangler 4.162.0, local D1), with and without `--compatibility-flags enable_request_signal`, an AI Verify whose client disconnected after 3 s left its task `running` and its Provider connection open for the 70 s watched. To check AI Verify and Grok Bot Test on a deployed Worker, save an address that accepts the connection and never answers, which must be a public address because the Worker refuses a loopback one, close the client, and read whether that connection closes. For AI Verify, also read the task's row in `ai_tasks` with `wrangler d1 execute --remote`. The GitHub, Vault mirror and Reddit account Verify call fixed hosts, so no outside observer sees their upstream request end, and the MCP transport's close has no outside observer either, so this entry gives no check for them.
- That an invocation log of a callback request holds a URL without its query, and that the stored logs hold no bot error text. Read a log of a callback request, and the container proxy's access log.

## Vault mirror

Publishing each Item note to GitHub lists the whole Items folder. If the listing exceeds the 8 MiB response cap in `vaultRequest`, the writer stops at the queued Item before it reaches Topic pages, the Index or the Log. No note publishes while that Item waits. A modelled listing of about 195 bytes per Item reached the cap near 43,000 Items. The size of GitHub’s real listing is unmeasured. See [Vault mirror](vault-mirror.md).

Not verified on either install target: a real GitHub `Retry-After` answer followed by a wait and a completed drain. Imports of 600 Items and two probes of 450 impossible-head mutations drew no rate refusal, and sending more load to force one is not an option. The proof needs a naturally returned `Retry-After`, a queued note kept through that deadline, an early tick that makes no GitHub attempt and a later tick that publishes the note, on each target ([Vault mirror](vault-mirror.md)).

## Fetching links

### Reddit share links

- Not verified: why Reddit answered 403 to every share link request from the GitHub runner (2026-11-08) and 301 from the development machine. The 403's body and headers were not logged.
- Not verified: a share link that redirects to another host, a burst in one Import, a share link whose post was removed, `/u/` share links, and whether one comment can carry both its old 7-character id and the 12-character id new links use. That fact decides whether the Extension's canonical address joins an Item made by an older share link.

### Short-link aliases and link titles

Not verified, because no stable public page or on-demand service produces the case, and the container's adapter reaches only globally reachable addresses, so no local redirect server can stand in for a short link host:

- A short link whose target moves or dies between two Pastes, and two simultaneous Pastes that resolve to different targets.
- Two first saves of one short link that run at the same time, which the single-process test database cannot overlap. Core tests cover the alias guard of each batch: `holdsNoRival` in the success batch and the alias check of the failure write.
- That a Paste that has read its alias and is still resolving shows nothing, because it writes nothing before its batch.
- The repeat Paste of a short link whose alias ends at a Reddit share link, through `saveItem`: the core tests call `saveResolution` with a literal resolution and the stored alias, so what the Paste writes for each resolution is checked. Three parts are checked only by reading, because no local host can answer for a short link host or for Reddit: the early return from the alias when its address is no share link, the call from `saveShortLink` to `resolveShortLink` for a stale alias, and the second hop of `resolveShortLink` from a short link to a share link and on to its post. A change that makes `saveShortLink` answer from a stale alias without resolving, or that passes `saveResolution` another alias than the one it read, passes every test. A `POST /api/items` run with only the loopback interface up (`unshare -rn`) tells it apart in one state: when another alias has already moved the Item to its post, the current code queues the fetch at the Item's own address and that change queues it at the share link (2026-11-24). The same run gives the same Item, alias and jobs while the Item is still under the share link. No core test holds the run, because with the network up the Paste asks a real short link host, and a core test reaches no host on the internet ([Testing](../testing.md), Core tests).
- A meta refresh that leads to the target's Item, to a private address, to Reddit or X, past the 20th redirect, or with a delay above 0.
- A `<title>` after the 512 KiB cap, a remote title that changes between two Pastes, and the `deflate` encoding on a page with a title.
- The paste box's notices for `unreadable` and `failed`.
- How many bytes a hop reads for a page that is not HTML. The paste outcome is the same either way.

Open: the name check is missing on the local Worker under `wrangler dev`. A name that resolves to loopback, such as `localtest.me`, passes the core check there, because the Worker adapter calls the global `fetch`, which has no hook between the lookup and the connection. Run a Paste of such a name to see whether workerd connects.

### Cloudflare's origin error on the Worker

On 2026-11-25 a throwaway deployed Worker that fetched a host that does not resolve got Cloudflare's `530` with the body `error code: 1016`, 6 of 6 runs over two host names, with `global_fetch_strictly_public` off and on. Not verified: a Paste on a deployed Instance that gets this answer through `originFetch`. `originFetch` turns Cloudflare's `530` with the body `error code: 1xxx` into a network failure ([Fetchers](fetchers.md)), but only Cloudflare sends that answer, and `wrangler dev` does not. The core test sends that status and body from a local server, in one chunk, in two chunks and with a trailing newline, and covers the answers that pass through unchanged: a `530` with another body, a `503` or a `200` whose body is an error code, and a redirect.

### Article images, long post texts and Defuddle

- Article images: the failure reasons `timeout`, `refused`, `redirect-limit`, `unsupported` and `type-mismatch`, a base64 image over 2 MiB, a percent-escaped `data:` payload, a Reddit or X address as an image's first address, a `<base href>` page, an image host that stalls past the 120 s deadline, a storage failure during `put`, the media publication on a deployed D1, and the Restore of `media` rows.
- A fresh Paste of a text over 1,000,000 bytes on the Worker. It reads at most 900 KiB of HTML, so no page gives that much Markdown.
- File cleanup: that a delete by a runner whose finish was rejected removes its file, the cleanup over more keys than one page on the Worker, a delete that R2 refuses, and a cleanup that meets the temporary file of an overtaken writer that is still writing.
- Defuddle's memory on deployed Workers and its own share of the CPU.

### Fetcher plug-ins

- Not provable by design: a synchronous loop, memory growth, a timer and `process.exit()` in a plug-in are not stopped ([Fetchers](fetchers.md), Plug-ins).
- Not verified: a module whose top-level `await` never settles, a plug-in installed as a package with its own `node_modules` in the mount, and the deadline on a real hung network call inside a plug-in.

### GitHub

No run has read a repository from a deployed Worker, and no run from the development address can exhaust the budget other programs there share.

- Limits: the headers and message of a real primary or secondary limit, whether GitHub answers 403 or 429, a `retry-after` in HTTP-date form, the attempt count (two deferrals, then the `rate-limited` failure), the waits of a limit with no usable time, two limited answers that extend the cooldown at once, the 24-hour queue delay clamp, and recovery after a real limit.
- No test covers the cooldown check on a Paste, the deferral under a held claim, the screens, and Try again from the terminal `rate-limited` failure during a cooldown. A Paste of a GitHub link in a test would reach `api.github.com` as soon as the cooldown ends.
- The fetch: a `status` outcome for any answer but a 404, a README over `README_ANSWER_BYTES` (570 KiB to 1 MB would spend the shared budget), a README that is not Markdown, that `X-GitHub-Api-Version` takes effect, and that no other host receives the GitHub headers.
- The token: a CI run with the workflow's own `GITHUB_TOKEN` (limit 1,000 per repository), a working token that GitHub revoked after it was saved, that a redirect to another origin drops the token, the refusal of a repository marked `private` before the README request, and a rate-limited answer to a request that carried a token.

## Reddit account, fill and Extension

### Reddit account and fill

Not verified:

- Reddit's answer to the deployed Worker over time. A throwaway Worker got 200 for a thread's `.json`, a comment's permalink and `me.json` on one day ([Decisions and evidence](decisions-and-evidence.md), Reddit), and no check repeats it. If Reddit refuses Cloudflare's addresses again, three refused threads in a row expire the session ([Fetchers](fetchers.md), Request limit and session health).
- A real logged-out `me.json` answer. Reddit answered 403 to an altered cookie and to no cookie. A 401, or a 200 without a `t2` name, marks the session as logged out at once, and neither was observed.
- How long Reddit keeps a session valid, the third attempt that falls through to the archive after two 429s, and a run of 100 links.
- The limits of the shared fill loop (`fillAnswers`): the 500 ms spacing, the stop at the first 429 or on a used-up window, the 8 MiB bound, the deadline, the abort signal and the per-request check that the account is still connected. Only live runs prove them.
- A thread the parser has not met: a `kind` other than `t1` and `more`, a field that is `false` where the parser expects a number, a statement parameter of 1,500,000 bytes, the number of statements and the batch size D1 accepts for a thread near 4 MiB, and a fetch job that is running while a thread is supplied.

### Extension in real browsers

Chrome 157 and Firefox 160 saved threads, ran a Fill and gained Reddit access against a container Instance (2026-11-19). [Extension and Threadsift bot](extension-and-threadsift-bot.md) holds the build details.

Not verified:

- A Fill whose permalink requests reach the 150 s deadline (`THREAD_READ_DEADLINE_MS`) in Chrome's worker or Firefox's event page, the Markdown and title the page fallback produces, and the total response size of a whole large thread. Chrome stops a worker when a single request runs longer than 5 minutes ([Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)).
- The browsers' own Reddit permission prompts on Turn on and Connect Reddit, and the physical toolbar click. The runs pressed keys through `xdotool` in Chrome and turned `extensions.webextOptionalPermissionPrompts` off in Firefox.
- Cancelling a Fill and framed Instance pages in Firefox. The `frameId` check on the relay port cannot be reached from a page.
- A signed Firefox update through the store.
- A CRX upload of a new version to the Chrome Web Store. On 2026-12-07 the [refusal check](ci-releases-and-rollback.md#extension-stores) sent the signed CRX of 0.9.0, the version the store holds, with the headers that [Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api#upload-a-package-to-update-an-existing-store-item) names, and the store answered with HTTP status 400, reason `INVALID_PACKAGE` and a violation that names the manifest's version ([run 47765856522](https://github.com/KyaniteHQ/threadsift/actions/runs/47765856522)), so the store read the CRX's manifest and refused it for its version. The same run read `fetchStatus` from the store before the upload. Not verified: that the store accepts the CRX of a newer version and its signature, whether it checks the signature before the version, the `cancelSubmission` and `publish` calls, which ran only against a recording stand-in for `fetch`, whether `fetchStatus` lists a draft, and the 120 s wait for an `IN_PROGRESS` upload and the 60 s readback (guesses). The first signed release shows them.
- The causes the Extension names for a failed call ([Extension and Threadsift bot](extension-and-threadsift-bot.md), Why a call failed): the popup's texts in Firefox, two calls to the same address and method at once (both get no cause), and a browser that refuses the `webRequest` listener. Runs on 2026-11-27 covered the settings page in Chromium 156 and Firefox 160 and the popup in Chromium 156.
- Not run by the gate: the Extension's `budget-spent` state. No check saves through the Extension, in a browser or by calling its save code, against an Instance whose agent token has spent its Daily budget.
- Not verified: how the Threadsift bot script handles a 429 from a real Instance (it maps `save:429` to `budget-spent`); no live run checked it. Outside clients' handling of 429 and `Retry-After` is not checked.
- That a Reddit post page's `<title>` ends in the community name, which is why the Extension takes the title from Defuddle's Reddit extractor. Save a Reddit post page with the built Extension in Chromium and compare the stored title with `document.title`.

## X reader

### Grok CLI as the X fetcher

The Grok CLI (grok 1.0.77) read X links on the owner's container Instance (2026-11-15 to 2026-11-19), and the sign-in, signed-out and no-replies cases ran. Settings said Signed out about 18 hours after the last write of `auth.json` on 2026-11-16, and the cause is unconfirmed.

Not verified:

- That the trial's tool list file is the list the real run uses. It is not a documented interface, and each real run is also checked after it ends.
- That the probe run catches every local action. It asks for three named actions and checks for those paths and the marker only, so a CLI that acts only on another prompt passes it. [Fetchers](fetchers.md#the-check-at-run-time), What the trial does not show, lists what it leaves out.
- That a later grok release still writes `grok update`'s binary under `$GROK_HOME` ([Fetchers](fetchers.md), The update). It did from 1.0.88 to 1.0.92 on 2026-11-27. If a release writes elsewhere, the app finds no staged binary, logs `download-failed` and keeps the binary in use.
- A refused update of a real release. The container runs of 2026-11-27 refused staged binaries only through stand-ins: a wrapper that drops `--disallowed-tools` from the real 1.0.92 (`extra-tools`), and scripts that write an asked file or print the marker without calling xAI (`probe-acted`). No real release has failed the trial.
- The refusal texts and exit codes for a rejected login, a usage limit and a declined answer.
- Whether renewal during an X fetch writes back through `GROK_AUTH_PATH`, and whether two grok processes that renew the same login at once both keep a working login.
- The process-group behaviour of grok on `SIGTERM`, whether a signed-in `grok -p` takes the daemon route (which names tools differently), xAI's remote settings, and whether session history syncs to code.grok.com.
- Whether the answer is verbatim and complete outside the browser comparisons, for quote posts, media and long-form articles, and a reply count above 500 or above the 6 reply searches the prompt allows (`MAX_REPLY_CALLS`).
- What a hostile post makes the model do with the backend `web_search` and `open_page` tools. The isolation rule allows them, because they cannot be removed without removing both X tools. `--max-turns` counts model turns, so the prompt's limit of 6 reply searches is a request and not a bound.
- That the model answers `found: false` only for a missing post (one of three runs on a public post did, 2026-11-13, so the fetch reads again up to 2 more times), and the fetch time of a post with many replies.
- Grok CLI as a Provider: every case that needs a Grok login, listed in [AI tasks and Providers](ai-tasks-and-providers.md) (CLI executor, Grok CLI).

Not buildable: a check of the stored texts against what the X tools returned. grok 1.0.77 records the model's answer and the tool calls with their input and never the results, in every output format and log (probe of 2026-11-13). The texts are checked against X's oEmbed answer instead.

### The check against X

Not verified ([Fetchers](fetchers.md), The check against X):

- That the stop at the first 429 holds against X's real 429. No committed test reaches it, because the core tests send no request to X.
- That an intake answer queues one `x_verify` job and that a slice that made progress leaves no wait reason.
- A run of the verification job on the Cloudflare edge.
- A thread of the size `MAX_ROW_BYTES` allows on D1, the cut rule for a real post with two or more links before the cut, and the mark of X's cut for a character that counts more than one (emoji, CJK).
- Whether X's terms allow the oEmbed check, a limit of X's endpoint above the 150 sequential requests probed, a cut long post whose cut leaves no marker, the tail of a cut post (stored unverified), the part of a link address that X's display does not show, and whether a reply belongs to the thread beyond its id order.

### Which reader the Worker chose

Not verified: which reader the deployed Worker's rule chose for the bot's X link send (the task row does not show it or why), and the Worker's refusal of `grok-cli` beyond a `wrangler dev --local` run. The repository cannot build the Worker's ports for a test, so the helper `sendWithPublicOnlyAiAndNoXFetcher` copies the two values that matter (`xFetcher: null` and `ai.publicOnly: true`) into the Node app, and a change to the Worker's ports does not fail those two tests.

### Cause notes

An Item's `xNote` has 26 values (`X_READ_NOTES`): 17 for the Grok Bot and the grok CLI and 9 `api-*` notes for the X API reader, whose causes the X API outcomes table in [Fetchers](fetchers.md#outcomes-and-notes) lists. The container checks observed 5 on a real Item: `cli-signed-out`, `cli-failed`, `x-unconfirmed`, `bot-failed` and `x-post-absent`. `bot-not-set-up` and `cli-not-installed` need a container with no bot settings or with the CLI removed. The other ten need these conditions:

| Cause note | Live condition |
|---|---|
| `cli-not-proven` | A CLI whose trial or run lists a local tool or acts on a file |
| `cli-unconfirmed` | A run whose tool list is missing, a binary change between the trial and the run, or an inconclusive trial |
| `cli-usage-limit` | The CLI exits with an `error` answer whose message matches the usage-limit pattern |
| `cli-unreachable` | The CLI exits before the deadline with an `error` answer whose message matches the network pattern |
| `bot-key-unopened` | The explicit Grok Bot choice with an unavailable secrets store or a saved key the Instance cannot open |
| `bot-address-refused` | The explicit Grok Bot choice with a stored webhook address that now fails validation, which Settings blocks saving |
| `bot-timed-out` | The fetch gives up after its latest intake task stays unanswered or fails with a timeout (task deadline 60 minutes) |
| `bot-unavailable` | An accepted Grok Bot intake answer with `unavailable` |
| `x-answer-refused` | A decoded CLI thread that fails the Item's thread or storage rules, or a verified thread that fails the publish rules |
| `x-fewer-replies` | A verified reread that would store fewer replies, Author thread follow-ups included, than the Item already holds |

### Grok Bot as the X reader

Two X link sends ended `ready` with `fetch: ok` on the owner's container Instance (2026-11-18, 2026-11-19), and a real bot answered 11 of 12 sends on 2026-11-13.

Not verified:

- Whether the bot reliably reads the right replies, their parents, the Quote chain and the photo addresses. No recorded run since bot-v8 checked photo addresses from the bot's X tools.
- Whether the bot keeps the texts verbatim, leaves quote and media links out of the text, supplies a Digest that fits `DigestSchema`, and keeps Topic and Tag names in step with the Instance's lists.
- The time from Paste to a ready Item at volume and the bot's X read limits. The 30 calls a minute and 1,000 a day were checked for the archive search only.
- Whether the credential stays at the saved address on a redirect. No real Instance has answered the callback script with a redirect.
- A successful Worker claim at the deadline. Only the failure path ran under `wrangler dev --local`.
- The waiting texts for `grok-bot` and `topic-busy` were not reviewed in Impeccable.

### X API reader

Probes S4 and S5 each read one post through the Instance's reader and published its Item, on the container and on the Worker ([CI, releases and rollback](ci-releases-and-rollback.md#x-api-probe)). The core tests of the planner, the counter and its charge rule, the mapper and the notes show them on literal X answers. The S4 and S5 dry runs (`X_API_DRY_RUN=1`) run the local Instance against a port that never connects.

Not verified:

- The answers for 401, 402, 403 and 429: the `usage-capped` problem type, the `client-not-enrolled` and `client-forbidden` types, and a 403 whose detail starts `client IP not allowed`. They follow X's docs, and probes S1 to S3 saw only 200 and 503.
- That X answers a full-archive search with `start_time` set to the post's own time for a post older than 30 days. X's docs say it does ([decisions and evidence](decisions-and-evidence.md#full-archive-search-window)).
- The worst case of a lookup, 4 posts and 4 users. It counts one referenced post for each of X's 3 reference types, and no run has measured an answer near it.
- The price of `GET /2/usage/tweets` and `GET /2/usage/credits`. The Instance counts each at 0.20 USD.
- Whether a request with no answer, a 5xx answer or a 200 of an unknown shape was billed. The Instance counts each at its worst case.
- The price of a batch compliance job of a whole library. Probe S7 sent 10 ids and the balance did not move, which bounds the price below 0.001 USD an id because the balance moves in 0.01 USD steps. The Instance reserves that bound for each id before a job starts and counts the measured fall of the balance after it plus the price of one balance read, so the daily check limit holds either way. A billing lag after the second balance read would undercount.
- The longest delay before the batch job reports a delete. Four jobs and 7 deleted posts (2026-12-06) saw it between about 40 and 75 min, and one job 46 min after a delete returned nothing while another returned deletes 40 to 46 min old. No run has found a bound, so a delete may reach the daily check later than the next day's.
- That Check now's lookup bills only the posts X still shows. Probe S3 measured one deleted, one protected and one suspended post, each answered 200 with an error entry and no charge. No run has sent 100 ids at once, so the reservation of 100 posts and the refund that follows are not measured.
- The error entries the lookup answers for the posts of a suspended or deactivated author. Probe S3 saw one suspended post; X's docs name only `resource-not-found` and `not-authorized-for-resource` ([fetchers](fetchers.md#outcomes-and-notes)).

Not built:

- The ids of an Author thread's follow-ups for a thread read before `threads.follow_up_ids` existed. They are stored from the next read of the Item on; until then the [daily check](decisions-and-evidence.md#the-daily-check-of-stored-x-posts) cannot report a deleted follow-up of that thread.
- Copies of a withdrawn post that the Instance cannot reach: an Export the owner already downloaded and the Vault's Git history keep what they held when X removes the post.

## Ingest pipeline on the Worker

Not verified:

- That Cloudflare enforces `limits.cpu_ms` at 300,000. A passing run does not show it. Memory safety was not measured.
- The 2-minute fetch deadline for the built-in redirect chain. No public chain stays under 8 s per hop and runs past 2 minutes, so only the 8 s hop deadline ran.
- A duplicate message for a `done` job on the Worker, and the second retry delay of 2 minutes by waiting (only the stored next attempt time proves it).
- That a titled Item whose refresh times out keeps its title in `settle`. No real request makes a titled Item time out.
- That a hidden tab stops the per-Item reads. `pollItem` checks `document.hidden`, but headless Chromium reports `visible` for a background page.
- Two saves of one link at the same moment. Neither local runtime interleaves two requests between the lookup and the insert, so 20 simultaneous saves pass even without the conflict clause that deployed D1 needs.
- The tie-break of `GET /api/items` on `id` when two Items share a saved date, the focus that Try again leaves on the list, and the loading skeleton's height.

## Providers

- Anthropic, OpenAI and xAI: a successful Digest or Verify, the request each vendor accepts (headers, body, the structured-output format, OpenAI's strict JSON Schema with the Digest schema's limits), and the `declined` and `cut-off` classifications. Only the wrong-key refusal ran against the real vendors. One Verify per row with an owner's key settles a successful request. `declined` and `cut-off` stay unverified until a real run reaches each outcome, because Verify sends one benign sample.
- Effort for Anthropic, xAI and OpenRouter, the request. No real request carried a level. Anthropic's `output_config.effort` goes with the `anthropic-version` header the AI SDK sets, which differs from the one in the Effort page's own example. xAI's `reasoning.effort` on the Responses API and OpenRouter's `reasoning.effort` are read from the pages. One Verify with a level per Provider and a real key shows whether the Provider accepts the request, and it does not show whether every level of the list works.
- Effort, the model lists. The shape of each model list entry is read from the documentation pages and ran only against local servers that follow them. A real list answer per Provider shows whether the parsers read it. Whether an OpenRouter model with `supported_efforts: null` takes every level stays open, and Threadsift offers none for it.
- Effort, the refusal. The wording of each vendor's 400 for a refused level is unverified, because no real Provider refused a level. The mapping looks for the effort parameter's name in the message, and a refusal worded otherwise ends as `no-json`. Verify sends one level and never reads the model list, so a successful Verify shows no refusal wording.
- Workers AI binding: a Reddit thread's Kept comments, Verify through the binding, JSON Mode schema failures, capacity (`3040`), the daily allocation (`3036`), `3042`, `3007` and `3008`, timeouts and cancellation, and the deployed version metadata. Which JSON-mode models other than `@cf/meta/llama-3.3-70b-instruct-fp8-fast` return the Digest schema is unknown.
- `grok` with a real Digest prompt, lease expiry under a slow model, and Preact compat with the app's libraries.

### Claude Code executor (container, version 2.1.319)

Not verified:

- A usage-limit answer. No run can exhaust the owner's plan, so the mapping of `api_error_status` 429 to `provider-busy` is read from the shared table.
- The deadline expiry (only an abort through a closed Verify request and through Instance shutdown ran), the `SIGKILL` after the grace period, the output caps, and a stdin error or an abort while the child starts.
- `--safe-mode` with an admin-managed policy (the image has none).
- A login made with `claude auth login`. Only the environment token ran, so `/data/claude` as a login store surviving a recreated container rests on the CLI's own documentation ([authentication](https://code.claude.com/docs/en/authentication#credential-management)).
- `CLAUDE_CODE_DISABLE_ATTACHMENTS` changing a Digest, and Claude Code versions other than 2.1.319.

### Codex executor (container, codex-cli 0.167.0)

Not verified:

- The failure messages that map to `provider-busy` (`hit your usage limit`, `at capacity`, `exceeded retry limit`) and to `declined` (`content_filter`). They come from strings in the binary, and no run can exhaust the owner's plan or trigger a filter.
- The deadline expiry, the `SIGKILL` after the grace period, the output caps, and a stdin error or an abort while the child starts, for the reasons given for Claude Code.
- The start-up catalog limits (30 s, 8 MiB) and an unparsable catalog, aborting a task that waits for a slot, stopping both runners at once, and a listed model other than the default.
- The check-to-`exec` window and the cloud-managed requirements layer ([AI tasks and Providers](ai-tasks-and-providers.md), CLI executor (Codex)), a `/etc/codex/managed_config.toml` in the automatic suite, and a start-up race that creates `skills` or `AGENTS.md` between the inspection and the creation.
- A login made with `codex login --device-auth`. The proof wrote `auth.json` into `/data/codex` from a file, so the login store surviving a recreated container is shown for a file the CLI reads and not for one it wrote. A revoked login and versions other than 0.167.0 are unverified too.
- A version that changes the catalog or prompt shapes makes the start-up load fail or the check answer `unreachable`, and a change in any field the loose schemas let through goes unnoticed.
- OpenAI allows ChatGPT-account sign-in on trusted private infrastructure only ([AI tasks and Providers](ai-tasks-and-providers.md), CLI executor (Codex)). Whether a hosted Threadsift qualifies is not decided.

### OpenRouter Connect

Not verified, because no real run can make OpenRouter or the Instance behave so. The mapping is read from code:

- An expired or already used code, a slow or redirecting exchange endpoint, an oversized answer and a 200 answer that is not a key.
- A crash after OpenRouter made the key and before the save, and a guarded write that commits while its answer says it did not.
- An error while preparing the settings row after the exchange, and a Connect that completes while the saved key cannot be opened.
- A malformed `THREADSIFT_PUBLIC_ORIGIN` on the Worker, a TLS-terminating proxy that rewrites `Host`, and a password reset that ends the owner's sessions before the callback.
- The `activation-pending` path after the 45 second bound runs out. OpenRouter did not stay inactive that long in any run, and the bound has no setting.

The container wake after a successful Connect is also unverified. The code opens Digest jobs and wakes the loop after the key becomes active. No end-to-end Connect run measured that wake.

## Grok Bot task runs

On the owner's container Instance, all six Provider task kinds (`digest`, `topic_overview`, `related_pick`, `proposals`, `topic_proposals`, `disagreement_proposals`) ended `done` with no refusal (2026-11-18, 2026-11-19), and the X link read stored 46 of a post's 351 replies. One Grok Bot answers one Instance.

Not verified:

- Whether two sends for one task wake two bot runs. The lifecycle assumes at-least-once delivery and accepts the first valid answer.
- How long a Grok Bot shell call may run before it is stopped, and whether a stopped call sends SIGTERM first. The bot script waits 20 seconds for a task's lock (`TASK_LOCK_WAIT`), a guess.
- The bot's concurrency, run length and token use per task ([AI tasks and Providers](ai-tasks-and-providers.md), Grok Bot), whether it can cancel a run (after the deadline included), and its webhook body size limit.
- Settings Verify through the result route against a real bot. Its 60-second wait (`VERIFY_WAIT_MS`), the in-flight cap of 10 (`GROK_BOT_IN_FLIGHT`) and the 1-hour deadline are choices without measurements.
- The Queue wake after a result on the Worker.
- A Worker reaching a private address through a public name, an unsupported port and an IP literal on a deployed Worker, and a saved address on a custom domain in the Instance's own zone with `global_fetch_strictly_public` set (only a `workers.dev` address was measured).
- Whether the bot needed to repair and retry after `invalid`, which schema dialects beyond JSON Schema 2020-12 it accepts, the quality of its Digests, overviews and Proposals, and its time per kind.
- Whether a routine can read the saved agent token and use it to call Threadsift through the script. This is inferred.
- Retry accounting against a send the bot accepts. It ran offline with refused sends. The three weekly kinds write no `run.event` report when the bot answers with an error, and the route logs `grok-bot-error`.

## Digests, Kept comments and races

- Task owners: the atomicity of the claim check and the task insert. A revocation between a check and the insert needs a write between the two statements, and the attempt makes none. No trigger can order it, because SQLite fires triggers on writes and a BEFORE INSERT trigger on `ai_tasks` fires after the insert's own WHERE ran. The atomicity rests on the task being one statement. The Worker cannot count Provider requests, because it refuses private and plain HTTP addresses, so its proof of no call is the absence of an `ai_tasks` row.
- Kept comments: a real model answer with an id the prompt did not carry (the drop in `submittedAmong`) or one that repeats an id, forced malformed output, an empty model selection that replaces a non-empty one, a non-empty selection through Claude Code, a provider whose completion limit is under the allowance, and a stale result that lands between the candidate read and the publish. A caller Digest exercises the caller rule and not the drop.
- Automatic Digests: a real result becoming stale during an overlapping refresh, its discard and requeue at the same attempt count, and a mutation that removes that guard. The local Queue serializes consumers, and a live model gives a run no way to order the stale path without a fake or a sleep.
- The one hop: Reddit's own `.json` for a link post (`curl` answered 403 from the development host, 2026-11-11, and the Extension's request needs the owner's signed-in browser), an AI timeout after a hop that retries and fetches the page again, a refresh or caller Digest that lands between the hop and the model call, the hop on a deployed Worker, and a real GitHub limit.
- The empty-input Digest guard (`emptyInput`) through the app. No run places a commit between the job's read and its finishing batch, because a trigger inside the batch rolls back with it.
- A write that lands between the read and the guarded batch of one request is proven only where a test holds the lock (`lockedWriter`, a second process that holds the database file's write lock). The cases that run that way are Accept of a disagreement when a Digest changes after the read, Accept of an overview-gap row when a run is queued after the read, the removal of the GitHub token when another removal took it first, a Provider switch that abandons an answered Grok Bot task while its job applies the answer, and the start of a Topic overview task when another job inserted its own after the prepare. These stay unproven:
  - Accept of a Topic merge. `acceptMerge` writes before it reads, and the guard of the unit batch (`continueMerges`, reached by `sweep` and not by a route) has no entry that places a write inside it. Revision contention on a merge unit needs 50 repeated interferences.
  - A Provider that returns between the refused batch of an overview-gap Accept and its recheck. The recheck is a read, and no lock stops a read.
  - The Paste of an X thread with fewer replies than a thread that another Paste saves after its check.

## Access, HTTP and screens

- The shared assertive announcement has not been run with NVDA, JAWS or VoiceOver. Check a Paste failure and a refused form submission with each reader.


- Open: the throttle counts attempts across the Instance for each kind. Anyone who can reach the Instance can lock first-run setup, sign-in or an enabled password reset for up to an hour at a time. The sign-in lock also blocks the signed-in owner from changing the password. The operator can [clear the affected lock](../guides/self-hosting.md#clear-a-password-or-setup-lock). Open sessions and agent tokens keep working. A per-address count would need a trusted forwarded-for header, which neither target guarantees ([Access](access-owner-login-agent-tokens-mcp.md), Throttle).
- A request body well over 64 MiB on the container, or one that crosses a proxy. The 413 carries `Connection: close`, and RFC 9112 section 9.6 warns the client can get a reset before it reads the answer while it is still sending. Only bodies of exactly 64 MiB and of 64 MiB plus one byte on loopback ran, and each client received the 413.
- Two setups at the same moment. Neither local runtime interleaves two requests between the owner check and the insert, so the `ON CONFLICT DO NOTHING` on the `owner` row is what keeps one owner, and deployed D1 can interleave them.
- The CPU milliseconds of a password change on a deployed Worker (two scrypt runs in one request). It answered 204 in 1.6 s of wall time with no CPU-limit error.
- Not run by the gate: a late `signed-out` answer to a session check does not close the library after the owner signs in, and a failed Revoke keeps its question open with its alert. Both need a response that Playwright holds until a later action finishes, and no smoke file holds a response.
- Not run by the gate: the browser entries kept per database ([Data model outline](data-model-outline.md), The Note). After Sign in the Reader shows a stored Note draft and keeps new text even when the session answer comes late, and a late answer of an earlier database in one tab keeps the draft another tab stored for the current one. A run holds `GET /api/session` with a Playwright route; for the second, the route fetches the answer at once and fulfils it after the server at the same address restarted on another database and a second tab stored a draft, within the web app's 10-second check deadline. Both ran on 2026-11-28 against a container target on loopback.
- Not run by the gate: the Reader's reading place while its restore still waits for the fonts ([Web app](web-app.md), the reading place). Space on the bar's Back, or a key in the Note field followed by Back, closes the Reader and keeps the stored place instead of saving the top. A wheel scroll during the wait stays where it is when the fonts settle, and is saved when the Reader closes. A run needs an Item with a stored place below the top, so that a kept place differs from a saved top, and the font requests held open, for example by a Playwright route that continues each font request late, so that `document.fonts.ready` stays pending. Each action must happen before `READ_DEADLINE_MS` ends the wait. No smoke file holds a font request. One run on 2026-11-24 on the container target, in a phone-sized Chromium with the font requests held, showed each case.
- The look settings: a `localStorage` that refuses access with a `SecurityError`, and `100dvh` on a real phone (Playwright's mobile emulation draws no browser toolbar, so it cannot tell `dvh` from `vh`).
- The disagreement Pin ([Proposals](../proposals.md)): that its text is the agent's own reason sentence and cites no Item text beyond what the agent wrote. To check on a real Instance, select `from_name` from `pins` where `kind = 'items-disagree'` and compare it with the Summaries and titles of the two pinned Items.
- The Related Item pick ([Wiki](../wiki.md)): that joining the candidate terms with AND would match almost nothing, which is the reason for OR. Run the related-candidates query joined with AND over a seeded library and compare the counts with the OR query.

## Export and Restore

### Export

- The V8 fault behind the loop-free `fitting` in the Export slice code. The cause is shown only by flags on Node 26.13.1 (`--no-maglev` and `--no-maglev-loop-peeling` remove it, [Export entry count on Node 26.13.1](decisions-and-evidence.md#export-entry-count-on-node-26131) lists the flags that do not). No standalone case reproduces it, it is not reported to Node or V8, and the Worker target's runtime (workerd) and newer Node releases were not checked. `entriesOf` and `completeLines` have the same counting shape; a comparison of both with a reference on random inputs, run in one process with the Export and Restore core tests, gave the same results under both flag sets, and no wrong result was found.
- On a deployed Worker: a slice at the 8 MiB budget (the largest slice run was 3.9 MB), so the CRC-32 time over 8 MiB, the memory of a slice under the 128 MB isolate limit and the subrequest count of a slice are open. The Workers invocation metric counts `fetch` calls and not D1 or R2 binding calls, and Workers observability reports no memory figure.
- A browser saving a zip of several GiB from `GET /api/export/{id}/download`, the Worker download of a multi-gigabyte zip, a client that disconnects early on the deployed Worker, and a ZIP64 zip made by the whole export chain and not by the zip writer alone.
- The download limit on the Worker, from the Workers limits and not measured: it reads 2 objects per slice and the tail, each a subrequest of the one invocation that streams the zip, so 10,000 subrequests (Workers Paid) end a download at 4,998 slices ([Export, backup and restore](export-backup-and-restore.md) has the recount). The Cloudflare target does not support the Free plan. The largest download run on a Worker is 6.1 MB in 4 slices.
- About 440 D1 statements for the Item reads of a 40-Item slice, and up to 880 when every Item is read again after a miss, plus the one query for the ids, against the 1,000 queries of one invocation. Each attempt to read an Item also makes one R2 read for each stored image the slice takes, at most 20 (`ITEM_IMAGES_MAX`), and a miss repeats them, so up to 40 for one Item. The memory of a slice is open as well. Joining a slice's `dir` object into its `part` object would halve the reads. It is not built, because the planned library (4,000 Items) needs about 200 to 8,000 reads, under the 10,000 of Workers Paid. The 200 is 100 slices of 40 Items at 2 reads each, and the 8,000 assumes one slice for each Item. Both are guesses: an Item with more than 8 MiB of images spreads over several slices, so an image-heavy library needs more, and no library's slice count was measured.

### Restore

Not verified:

- The units of a zip of tens of GB or of millions of entries on a deployed Worker (each unit reads the central directory, so each one gets slower), the R2 reads of one unit, and the D1 query count of the busiest unit against the 1,000 queries of one invocation. Only per-minute counts exist, with at most 395 read and 571 write queries in the busiest minute of a Worker Restore.
- The memory of a `files` or `search` unit under the 128 MB limit. The bounds are arithmetic, and `wrangler dev --local` enforces no limit. `RESTORE_ANCHOR_BYTES` (256 KiB) was measured in Node under `--max-old-space-size=128`, not on workerd.
- The cost of reading a slice's part on R2. A slice reads its part as a stream from the start and skips to its window, because the file store has no byte range, so a slice reads on average half a part of 32 MiB for 1.5 MB of records.
- A browser uploading a zip of several GiB in 32 MiB parts, a slow link, a failed part, and a part of 32 MiB on a Worker.
- The request body limit of the owner's reverse proxy or tunnel, and an upload above 1 GB through one. No run crossed a proxy.
- A zip over 4 GiB. The core tests run the ZIP64 records of the zip writer and reader with 65,536 entries and with an entry at an offset past 4 GiB, but no run read or wrote that many bytes. A local Restore read a zip made before Digest and AI task pages were read together, at the same database migration. A zip exchanged between published releases remains unverified.
- A comparison of 20 searches and 50 Items with the source. The live proof compared 51 Item documents and 6 images, and no search.
- A real D1 row near the 2,000,000-byte limit of a bound string ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). `RESTORE_BIND_BYTES` keeps a window at 1.9 MB.
- How the owner finishes the Items that had an open job in an Export taken during an Import, because nothing resumes their work after a Restore.

The Restore checks only the CRC-32 and local header name of the Item note, image and post text entries, not their content.

A cancel after a Restore that wrote `reddit_settings` empties it, which reads as the default, because the Instance's earlier value is not stored. A cancel leaves `log_start`, so the Log keeps the date the restored library began.

## Threadsift bot, Share target and bot script

- Not run by the gate: the `failed` answer when `mark` cannot read random bytes. No core test exercises it. On 2026-11-21, a local run of `unshare -rm sh -c 'mount --bind /dev/null /dev/urandom && bash bot/scripts/threadsift.sh mark'` printed `failed` and `no random bytes` and exited with status 2. The `check` job leaves the setup action’s `unprivileged-userns` input at its default of `false`.
- Not run by the gate: the bot script's update path (`update`, the install, a refusal, `notice`, `skill-staged` and `skill-saved`). The install fetches from raw.githubusercontent.com, which a core test may not reach, and a listener that stands in for it is a fake. On 2026-11-29, a local run used a copy of the script with `RAW` set to a loopback listener and `--proto =https` removed, and a listener that answered `PUT /api/bot/install` and served release files ([Extension and Threadsift bot](extension-and-threadsift-bot.md#self-update)).
  - `bookmarks-cursor` printed its word and then installed a newer expected release, and the report after the install named the new version with the earlier skill. `skill-staged` then printed `staged <tag>`, and `skill-saved` printed `ok` and reported the new skill.
  - `update auto` printed `refused <tag>` and installed nothing for a release whose `SKILL.md` or routine file did not match its hash line. `notice` then printed `refused <tag>` once and `none` after it, also after a second refusal of that tag.
  - `update auto` printed `failed` for a hash list with an eighth name, and `waits <tag>` for a tag that the listener answered with 404 and for automatic install off; `notice` printed `none` after each.
  - `update auto` printed `older <tag>` for an older expected release, `notice` printed `older <tag>` once, and `update` with no word then installed that release.
  - After an install whose routine prompt differed from the one in the installed `setup.md`, `notice` printed `routines <tag>` once.
  - When `VERSION` changed to the expected tag or to a newer one while the listener delayed its answer, `update auto` fetched nothing and printed `current <tag>` or `older <tag>`.
  - A SIGTERM during the report that follows a refusal ended `bookmarks-cursor` and `update` with status 143 within a second and left no process.
  - No run exercised the update after `task-answer`, `task-intake` or `task-error`.
- No run on a real Bot has shown the bot's update. Not verified:
  - whether a routine run's call to the Instance, `update` included, waits on an approval card, and whether an Allow rule then lets it run unattended;
  - whether a routine run may replace the script, the guides, the changelog and the routine copies, stage a skill file and write `VERSION` on the Bot's computer, and fetch from raw.githubusercontent.com in a child process that runs after the run's own word is printed;
  - whether the skill loads at the owner's next message when that message is not about Threadsift, and whether the skill tool takes a skill of about 29 KB read from a file;
  - whether the main conversation posts a routine run's one-time alert when the owner is away, and whether a routine run posts the `refused`, `older` and `routines` alerts that its prompt allows as "the one-time alerts the skill allows";
  - whether the Bot's shell tool waits the up to 120 seconds (`UPDATE_DEADLINE`, a guess) that the update after a task answer or a cursor read can take, and the about 180 seconds that `update` with no word can take.
- Not run for the Threadsift bot: an off-topic request (a coding task, a reply on X, a general chat) to a freshly imported bot, which would show whether the short profile keeps the boundary when the skill is not loaded. The bookmark sync routine and the import of all bookmarks on the live bot are unproven live by the owner's choice (2026-11-15). The bookmark folder tools have never been called, so folders are not imported.
- The bot script's checks of an answer that a real Instance never sends: `failed` for a save whose 200 or 201 body has an `item.id` that is not an integer or a `url` that is not `/items/<item.id>`, and `failed` for a batch answer with fewer results than ids sent. A listener that answers by itself is a fake.
- The Share target: Android WebAPK installation, Threadsift in Android's share chooser, cold and warm share launches, the headers Android Chrome sends, and the session cookie inside the installed app. Each needs a real Android device or emulator. Chromium source says an Android `POST` share attributes the navigation to the app's origin, so the expected request is a `POST` with `Sec-Fetch-Site: same-origin` and the app's `Origin`. No wire capture shows it. If the installed app sent other metadata, the share would still open the library with the link in the paste box.

## Claims in other docs

Each entry names the doc that makes the claim and how to check it.

- [Jobs, leases and the schedule](jobs-leases-and-the-schedule.md):
  - An Item with post text and neither a Digest nor the failure marker gets a Digest job from the sweep. With Grok Bot chosen as the Provider, seed one that is not failed and has no open Digest job in a scratch database, run `sweepDigests` and count the Digest jobs.
  - A reopened caller job has no failure that repeats for the same content. Corrupt `pending_digest` in a scratch database so `attemptCaller` throws, run the job through exhaustion and count the Digest jobs `closeJob` reopens over several sweeps.
  - A second overview task for one Topic is refused as stale after the first stored the page. Start two Grok Bot overview jobs for one Topic with the deferral check off and read the second task's refusal.
- [Lint and format](lint-and-format.md): VoiceOver in Safari drops list semantics from a list with `list-style: none` unless the element carries the role. Open a page with `<ul style="list-style:none">` in Safari with VoiceOver on and check whether it announces a list.
- [Testing](testing.md): the image prune removes labelled images that no tag points to and no container uses, and never an image that carries a tag, even when two tags share an image ID. An image a container still used at a build stays untagged until a later build runs the same prune.
  - First check: build two images from a one-line Containerfile with `--label io.threadsift.smoke=true`, give the second a second tag with `podman tag`, remove the first one's tag with `podman untag`, run `podman image prune --force --filter label=io.threadsift.smoke=true`, and compare `podman images -a` before and after. The untagged image goes and the image with two tags stays.
  - Second check: start a container from the old image, rebuild the same tag, run the prune of `container:build` and look for the untagged image in `podman images -a`.
- [CI, releases and rollback](ci-releases-and-rollback.md): Nix makes 5 attempts at a throttled download by default before the job fails ([`filetransfer-retry-attempts`](https://nix.dev/manual/nix/2.36/command-ref/conf-file.html#conf-filetransfer-retry-attempts), Nix 2.36.0 manual; the pinned `install-nix-action` installs 2.36.0), and a retry wrapper on the same address would only hide the throttle. Run the gate cold on a pull request with the cache deleted, with and without a retry wrapper, and compare the 429 counts.
- [CI, releases and rollback](ci-releases-and-rollback.md), Releases: no tag has run the `plan` job, the moving image tags or the GitHub Release steps. Check on the first release candidate tag that `release` and the moving tags stay and that a prerelease is published, and on the first stable tag that each tag moves, that the draft lists every file before it is published, and that the release carries the Latest mark. Check on the first release candidate tag too that the `plan` job fails while the bot tag that `SKILL.md` pins is not on `origin` (`tools/bot-release.sh published`), and passes once it is.
- [CI, releases and rollback](ci-releases-and-rollback.md), Extension stores and Store status: no run has made the `extension` job attach the three Extension files or submitted a version to either store. The manual dry run of 2026-12-05 (run 47502137753) signed in to both stores and read each store's state, the Chrome Web Store with the token that `google-github-actions/auth` makes, and the refusal check of 2026-12-07 ([run 47765856522](https://github.com/KyaniteHQ/threadsift/actions/runs/47765856522)) uploaded a signed CRX of 0.9.0 with that token, which the store refused for its version. Check on the first release candidate tag that the prerelease carries the three files and the `stores` job is skipped, and on the first stable tag that both stores list the version as submitted.
- [Fetchers](fetchers.md): every primary limit GitHub documents is per hour, which is why `MAX_COOLDOWN_MS` is one hour (list each primary limit's period in the REST API rate limits docs).

## Product

The spec's open items stay open: hosted pricing and whether it includes AI ([the spec](../spec.md), Later). Three points of X's developer terms have no published answer: whether a Digest and a Topic page overview must go when their post is deleted on X, whether a shown X post needs a lookup first, and whether a public demo of other authors' posts fits pay-per-use ([Decisions and evidence](decisions-and-evidence.md#x-developer-terms)). The first two are risks wherever an Instance stores or shows X content. The owner's forum post of 2026-11-27 asks where a pay-per-use developer sends a use case that names the step that sends post text to a Provider for a Digest. It was not public on 2026-12-05, so X has not answered it. The Digest of an Item read through the X API does not wait for the answer ([Decisions and evidence](decisions-and-evidence.md#x-developer-terms)).
