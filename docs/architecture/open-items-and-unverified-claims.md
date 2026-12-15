# Open items and unverified claims

This page lists what v1 does not fully build, what it has not proven by a real run, and what the gate does not run. "Not verified" means the code handles the case as written and no real run reached it. Such an entry leaves when a run proves it, and the proof goes to the doc that owns the topic. "Not run by the gate" marks a case that no test or smoke repeats, so a later change can break it unseen. Such an entry says why the gate cannot run the case or what a repeatable run needs. When a run by hand showed the case, the entry names that run. The entry leaves when the gate runs the case, and a run by hand does not remove it. A case that needs a vendor to answer on demand, a clock to pass or a failure to happen stays here with the run that would settle it, because [Testing](../testing.md) allows no fakes, stubs or test-only seams.

## Deploy and update on Cloudflare

Not verified:

- Automatic [Worker rollback](ci-releases-and-rollback.md#rollback) on Cloudflare. A hosted run must restore the recorded version after a failed session check, confirm HTTP 200 and still fail the job. A run that applied a migration must skip recovery.
- Why the deploy button omitted workflow files from the private copy.
- A working preview build. The [self-hosting guide](../guides/self-hosting.md) turns off preview builds because the update pull request's preview failed.
- The update workflow when the copy's token lacks Contents, Workflows or Pull requests write access. Each refusal needs a token that lacks that one permission.
- `pnpm run deploy` into an empty Workers Paid account, and the setup page opening on that plan.
- That a client disconnect aborts `request.signal` on a deployed Worker, with a compatibility date of 2026-11-17 or later. No route is verified. On 2026-11-24, in two `wrangler dev --local` runs (wrangler 4.162.0, local D1), with and without `--compatibility-flags enable_request_signal`, an AI Verify whose client disconnected after 3 s left its task `running` and its Provider connection open for the 70 s watched. To check AI Verify and Grok Bot Test on a deployed Worker, save an address that accepts the connection and never answers, which must be a public address because the Worker refuses a loopback one, close the client, and read whether that connection closes. For AI Verify, also read the task's row in `ai_tasks` with `wrangler d1 execute --remote`. The GitHub, Vault mirror and Reddit account Verify call fixed hosts, and the MCP transport's close has no outside observer, so no check exists for them.
- That an invocation log of a callback request holds a URL without its query, and that the stored logs hold no bot error text. Read a log of a callback request, and the container proxy's access log.

## Vault mirror

Publishing each Item note to GitHub lists the whole Items folder. If the listing exceeds the 8 MiB response cap in `vaultRequest`, the writer stops at the queued Item before it reaches Topic pages, the Index or the Log. No note publishes while that Item waits. A modelled listing of about 195 bytes per Item reached the cap near 43,000 Items. The size of GitHub's real listing is unmeasured. See [Vault mirror](vault-mirror.md).

Not verified on either install target: a real GitHub `Retry-After` answer followed by a wait and a completed drain. Imports of 600 Items and two probes of 450 impossible-head mutations drew no rate refusal, and sending more load to force one is not an option. The proof needs a naturally returned `Retry-After`, a queued note kept through that deadline, an early tick that makes no GitHub attempt and a later tick that publishes the note, on each target ([Vault mirror](vault-mirror.md)).

## Fetching links

### Reddit share links

- Not verified: why Reddit answered 403 to every share link request from the GitHub runner (2026-11-08) and 301 from the development machine. The 403's body and headers were not logged.
- Not verified: a share link that redirects to another host, a burst in one Import, a share link whose post was removed, `/u/` share links, and whether one comment can carry both its old 7-character id and the 12-character id new links use. That fact decides whether the Extension's canonical address joins an Item made by an older share link.

### Short-link aliases and link titles

Not verified, because no stable public page or on-demand service produces the case, and the container's adapter reaches only globally reachable addresses, so no local redirect server can stand in for a short link host:

- A short link whose target moves or dies between two Pastes, and two simultaneous Pastes that resolve to different targets.
- Two first saves of one short link that run at the same time, which the single-process test database cannot overlap.
- That a Paste that has read its alias and is still resolving shows nothing, because it writes nothing before its batch.
- The repeat Paste of a short link whose alias ends at a Reddit share link, through `saveItem`. Three parts are checked only by reading, because no local host can answer for a short link host or for Reddit: the early return from the alias when its address is no share link, the call from `saveShortLink` to `resolveShortLink` for a stale alias, and the second hop of `resolveShortLink` from a short link to a share link and on to its post. A change that makes `saveShortLink` answer from a stale alias without resolving, or that passes `saveResolution` another alias than the one it read, passes every test. A `POST /api/items` run with only the loopback interface up (`unshare -rn`) tells it apart in one state: when another alias has already moved the Item to its post, the current code queues the fetch at the Item's own address and that change queues it at the share link (2026-11-24). No core test holds the run, because with the network up the Paste asks a real short link host ([Testing](../testing.md), Core tests).
- A meta refresh that leads to the target's Item, to a private address, to Reddit or X, past the 20th redirect, or with a delay above 0.
- A `<title>` after the 512 KiB cap, a remote title that changes between two Pastes, and the `deflate` encoding on a page with a title.
- The paste box's notices for `unreadable` and `failed`.
- How many bytes a hop reads for a page that is not HTML. The paste outcome is the same either way.

Open: the name check is missing on the local Worker under `wrangler dev`. A name that resolves to loopback, such as `localtest.me`, passes the core check there, because the Worker adapter calls the global `fetch`, which has no hook between the lookup and the connection. Run a Paste of such a name to see whether workerd connects.

### Cloudflare's origin error on the Worker

On 2026-11-25 a throwaway deployed Worker that fetched a host that does not resolve got Cloudflare's `530` with the body `error code: 1016`, 6 of 6 runs over two host names, with `global_fetch_strictly_public` off and on. Not verified: a Paste on a deployed Instance that gets this answer through `originFetch` ([Fetchers](fetchers.md)). Only Cloudflare sends that answer, and `wrangler dev` does not.

### Article images, long post texts and Defuddle

- Article images: the failure reasons `timeout`, `refused`, `redirect-limit`, `unsupported` and `type-mismatch`, a base64 image over 2 MiB, a percent-escaped `data:` payload, a Reddit or X address as an image's first address, a `<base href>` page, an image host that stalls past the 120 s deadline, a storage failure during `put`, and the media publication on a deployed D1.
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

Chrome 157 and Firefox 160 saved threads, ran a Fill and gained Reddit access against a container Instance (2026-11-19).

Not verified:

- A Fill whose permalink requests reach the 150 s deadline (`THREAD_READ_DEADLINE_MS`) in Chrome's worker or Firefox's event page, the Markdown and title the page fallback produces, and the total response size of a whole large thread. Chrome stops a worker when a single request runs longer than 5 minutes ([Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)).
- The browsers' own Reddit permission prompts on Turn on and Connect Reddit, and the physical toolbar click. The runs pressed keys through `xdotool` in Chrome and turned `extensions.webextOptionalPermissionPrompts` off in Firefox.
- Cancelling a Fill and framed Instance pages in Firefox. The `frameId` check on the relay port cannot be reached from a page.
- A signed Firefox update through the store.
- A CRX upload of a new version to the Chrome Web Store. On 2026-12-07 the [refusal check](ci-releases-and-rollback.md#extension-stores) sent the signed CRX of 0.9.0, the version the store holds, with the headers that [Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api#upload-a-package-to-update-an-existing-store-item) names, and the store answered with HTTP status 400, reason `INVALID_PACKAGE` and a violation that names the manifest's version ([run 47765856522](https://github.com/KyaniteHQ/threadsift/actions/runs/47765856522)), so the store read the CRX's manifest and refused it for its version. The same run read `fetchStatus` from the store before the upload. Not verified: that the store accepts the CRX of a newer version and its signature, whether it checks the signature before the version, the `cancelSubmission` and `publish` calls, which ran only against a recording stand-in for `fetch`, whether `fetchStatus` lists a draft, and the 120 s wait for an `IN_PROGRESS` upload and the 60 s readback (guesses). The first signed release shows them.
- The causes the Extension names for a failed call ([Extension and Threadsift bot](extension-and-threadsift-bot.md), Why a call failed): the popup's texts in Firefox, two calls to the same address and method at once (both get no cause), and a browser that refuses the `webRequest` listener. Runs on 2026-11-27 covered the settings page in Chromium 156 and Firefox 160 and the popup in Chromium 156.
- Not verified: how the Threadsift bot script handles a 429 from a real Instance (it maps `save:429` to `budget-spent`); no live run checked it. Outside clients' handling of 429 and `Retry-After` is not checked.
- That a Reddit post page's `<title>` ends in the community name, which is why the Extension takes the title from Defuddle's Reddit extractor. Save a Reddit post page with the built Extension in Chromium and compare the stored title with `document.title`.

## X reader

### The check against X

Not verified ([Fetchers](fetchers.md), The check against X):

- That the stop at the first 429 holds against X's real 429. No committed test reaches it, because the core tests send no request to X.
- That an intake answer queues one `x_verify` job and that a slice that made progress leaves no wait reason.
- A run of the verification job on the Cloudflare edge.
- A thread of the size `MAX_ROW_BYTES` allows on D1, the cut rule for a real post with two or more links before the cut, and the mark of X's cut for a character that counts more than one (emoji, CJK).
- Whether X's terms allow the oEmbed check, a limit of X's endpoint above the 150 sequential requests probed, a cut long post whose cut leaves no marker, the tail of a cut post (stored unverified), the part of a link address that X's display does not show, and whether a reply belongs to the thread beyond its id order.

### Which reader the Worker chose

Not verified: which reader the deployed Worker's rule chose for the bot's X link send (the task row does not show it or why).

### Cause notes

The container checks observed 3 of the `X_READ_NOTES` values on a real Item: `x-unconfirmed`, `bot-failed` and `x-post-absent`. Each other note needs a live condition that no run has met, such as an unopened Grok Bot key or an intake task that stays unanswered.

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

Probes S4 and S5 each read one post through the Instance's reader and published its Item, on the container and on the Worker ([CI, releases and rollback](ci-releases-and-rollback.md#x-api-probe)).

Not verified:

- The answers for 401, 402, 403 and 429: the `usage-capped` problem type, the `client-not-enrolled` and `client-forbidden` types, and a 403 whose detail starts `client IP not allowed`. They follow X's docs, and probes S1 to S3 saw only 200 and 503.
- That X answers a full-archive search with `start_time` set to the post's own time for a post older than 30 days. X's docs say it does ([decisions and evidence](decisions-and-evidence.md#full-archive-search-window)).
- The worst case of a lookup, 4 posts and 4 users. It counts one referenced post for each of X's 3 reference types, and no run has measured an answer near it.
- The price of `GET /2/usage/tweets` and `GET /2/usage/credits`. The Instance counts each at 0.20 USD.
- Whether a request with no answer, a 5xx answer or a 200 of an unknown shape was billed. The Instance counts each at its worst case.
- The price of a batch compliance job of a whole library. Probe S7 sent 10 ids and the balance did not move, which bounds the price below 0.001 USD an id because the balance moves in 0.01 USD steps. The Instance reserves that bound for each id before a job starts and counts the measured fall of the balance after it plus the price of one balance read, so the daily check limit holds either way. A billing lag after the second balance read would undercount.
- The longest delay before the batch job reports a delete. Four jobs and 7 deleted posts (2026-12-06) saw it between about 40 and 75 min, and one job 46 min after a delete returned nothing while another returned deletes 40 to 46 min old. No run has found a bound, so a delete may reach the daily check later than the next day's.
- That Check now's lookup bills only the posts X still shows. Probe S3 measured one deleted, one protected and one suspended post, each answered 200 with an error entry and no charge. No run has sent 100 ids at once, so the reservation of 100 posts and the refund that follows are not measured.
- A refresh that the daily check queues on a demo Instance. A demo Instance runs only the daily check and the file cleanup (`DEMO_CHECKS`), so the fetch of an edited post never runs there.
- The error entries the lookup answers for the posts of a suspended or deactivated author. Probe S3 saw one suspended post; X's docs name only `resource-not-found` and `not-authorized-for-resource` ([fetchers](fetchers.md#outcomes-and-notes)).

Not built:

- The ids of an Author thread's follow-ups for a thread read before `threads.follow_up_ids` existed. They are stored from the next read of the Item on; until then the [daily check](decisions-and-evidence.md#the-daily-check-of-stored-x-posts) cannot report a deleted follow-up of that thread.
- Copies of a withdrawn post that the Instance cannot reach: an Export the owner already downloaded and the Vault's Git history keep what they held when X removes the post.
- Removing what a dropped reply left in a Digest that was already published. A reply drop (`droppedReplies`) deletes the reply's comment row and Highlights and does not touch the stored Digest, so a Summary or Key point written before the drop can still hold what the reply said. A Digest still being made is covered: its publish refuses when a comment it was sent is gone, and queues the Digest again. By the code, reached by no run.
- A bound on the withdrawals that the Daily check applies in one invocation. It applies every withdrawal of a downloaded batch in one invocation (`appliedResults`), unless a Restore hold stops it: the call then answers `held`, and the writes committed before the hold stay. A batch of deleted posts costs 3 D1 calls for each withdrawn Item, one read of the Restore hold, the queries of the plan, and one batch that reads the hold with the retired Exports. The plan's four lookups send their ids as JSON arrays (`jsonArrays`), and each array is one query of the lookup that sends it. The Item lookup sends root post addresses and the other three send bare ids, so the plan costs R + 3B queries, where R is the number of arrays of addresses and B the number of arrays of ids. Each page of a retired Export's objects that the cleanup deletes adds one read of the hold. With one array of each, 332 withdrawn Items cost 1,002 calls and pass the 1,000 D1 queries of one Worker invocation ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)), before the rest of the check's work, and the invocation can end after some withdrawals and before the check records its result. A run on the Node target on 2026-12-13 measured 9, 12, 15 and 18 calls for 1 to 4 withdrawn Items, each a root post with a stored post text file that no other Item quotes or follows, and 10 calls for 1 Item with one page of retired Export objects. It counted through `countedDatabaseCalls`, and `node --test test/x-verify-job.test.ts` asserts the 9 calls of one withdrawal. The limit is calculated, not run on deployed D1. The owner does not want a bound built. A bound on the work of one invocation, with the position and the counts kept across invocations, would end the refused queries, the repeated refreshes and the partial counts. By the code, a stop partway has these effects:
  - **Stop.** The refused query throws out of `appliedResults`, and `sweepWhenDue` logs `x-check-failed`. Nothing records the throw, so the `x_checks` row stays `running` with its job.
  - **Next tick.** `steppedBatch` reads the job, downloads the result again and plans from the library as it then stands. `rootItemsOf` leaves out an Item that holds `x-post-absent`, and the other three lookups read thread and reply rows that the withdrawal deleted, so a committed withdrawal is not planned again.
  - **Root deletions finish.** The withdrawals of deleted root posts finish over several ticks when the ticks run one after another, each can read the result again and each has queries left for one more withdrawal.
  - **Refreshes may never finish.** The refresh of edited posts keeps no position: `refreshedBatch` changes neither the address nor the `x_note` that `rootItemsOf` selects on. Each group of 20 Items costs 2 queries, so 10,000 Items with an edited root post take 1,000 queries for the refresh alone, before the plan and the write that ends the check (arithmetic from the code, reached by no run). Every tick then repeats the same groups until the check ends `timed-out`. If that check covered every id, the next one splits the ids by the age of the posts, which helps only where each part fits. A batch of 10,000 ids needs a raised check limit, because the default of 5 USD admits at most 4,600.
  - **Overlap.** On the Worker, `claimingRun` only spaces the starts of two ticks by 30 seconds, and nothing else keeps them apart. Two ticks that plan an Item before either commits both apply its withdrawal. On 2026-12-14 on the Node target, a script that called `appliedResults` twice at once for one deleted root post got `removed: 1` from both calls and left `generation` at 2. The second application spends 3 queries on an Item already removed, so more work is left for later ticks. A takeover of a Check now (`continuedManual`) records itself through `recordedRun`, which holds no condition on `touched_at`, so two ticks can both continue one Check now. By the code, both then ask X about the same posts, which costs X credit twice, and both add to `looked`. The Node job loop runs one tick at a time. Whether deployed cron invocations overlap is not measured.
  - **Files.** `deletedFilesQuietly` catches a refusal, so the last Item committed can keep its files until the [file sweep](database-and-search.md#files) reaches them.
  - **Counts.** `endedBatch` writes the counts of the plan of the tick that ends the check. The `removed` and `refreshed` counts that Settings shows therefore leave out what earlier ticks did. `looked` still counts the whole batch.
  - **Check now counts.** A Check now that stops partway through a chunk, at a Restore hold or a refused query, records nothing for that chunk, because `progressedRun` comes after `appliedResults`. The takeover builds its id list again from the library, so a post whose only stored copy was already withdrawn is not on it, and the manual result can leave out that removal.
  - **Time.** X's download URL lasts about 7 days from job creation ([Signed URLs](https://docs.x.com/x-api/compliance/batch-compliance/integrate#signed-urls)), and `downloadedBatch` also checks the job's `download_expires_at`. `JOB_DEADLINE_MS` is tighter: a check still running 40 hours after the Instance claimed it ends `timed-out`. X processes a job for at most 36 hours ([Job lifecycle](https://docs.x.com/x-api/compliance/batch-compliance/integrate#job-lifecycle)). The 4 hours between the two are a nominal margin, because the 40 hours also cover the creation of the job and the upload of the ids.
  - **A refused second read.** X's docs do not promise that a download URL can be read twice. A 401 or 403 answer ends the check as `download-expired`. An unreachable or rate-limited answer is tried again, and the sixth such failure, counted over all ticks, ends the check. The first tick an hour or more after a failed check can start a new job, if the token, the library and the check limit allow it. That job reserves credit again.
  - **Run.** On 2026-12-14 on the Node target, a test called `appliedResults` twice for three deleted root posts and inserted a real Restore hold row between the first withdrawal and the second (`node --test test/x-verify-job.test.ts`). The second call removed the other two in 12 database calls. All three Items then matched three Items removed in one call: `x-post-absent` with no title, author or post text, `generation` 1, and no file under the Item's prefix.
  - **Not verified.** No run has reached D1's refusal: the Node target has no query limit, and no deployed Worker has run such a batch. It is therefore unmeasured that the work before the check in the same invocation, such as the sweep and the Vault mirror, leaves each tick enough queries for one withdrawal. No run stopped a batch among quote, follow-up or reply removals, or applied a batch of edited posts past the limit.

## Ingest pipeline on the Worker

Not verified:

- That Cloudflare enforces `limits.cpu_ms` at 300,000. A passing run does not show it. Memory safety was not measured.
- The 2-minute fetch deadline for the built-in redirect chain. No public chain stays under 8 s per hop and runs past 2 minutes, so only the 8 s hop deadline ran.
- A duplicate message for a `done` job on the Worker, and the second retry delay of 2 minutes by waiting (only the stored next attempt time proves it).
- That a titled Item whose refresh times out keeps its title in `settle`. No real request makes a titled Item time out.
- Two saves of one link at the same moment. Neither local runtime interleaves two requests between the lookup and the insert, so 20 simultaneous saves pass even without the conflict clause that deployed D1 needs.
- The tie-break of `GET /api/items` on `id` when two Items share a saved date, the focus that Try again leaves on the list, and the loading skeleton's height.

## Providers

- Anthropic, OpenAI and xAI: a successful Digest or Verify, the request each vendor accepts (headers, body, the structured-output format, OpenAI's strict JSON Schema with the Digest schema's limits), and the `declined` and `cut-off` classifications. Only the wrong-key refusal ran against the real vendors. One Verify per row with an owner's key settles a successful request. `declined` and `cut-off` stay unverified until a real run reaches each outcome, because Verify sends one benign sample.
- Effort for Anthropic, xAI and OpenRouter, the request. No real request carried a level. Anthropic's `output_config.effort` goes with the `anthropic-version` header the AI SDK sets, which differs from the one in the Effort page's own example. xAI's `reasoning.effort` on the Responses API and OpenRouter's `reasoning.effort` are read from the pages. One Verify with a level per Provider and a real key shows whether the Provider accepts the request, and it does not show whether every level of the list works.
- Effort, the model lists. The shape of each model list entry is read from the documentation pages and ran only against local servers that follow them. A real list answer per Provider shows whether the parsers read it. Whether an OpenRouter model with `supported_efforts: null` takes every level stays open, and Threadsift offers none for it.
- Effort, the refusal. The wording of each vendor's 400 for a refused level is unverified, because no real Provider refused a level. The mapping looks for the effort parameter's name in the message, and a refusal worded otherwise ends as `no-json`. Verify sends one level and never reads the model list, so a successful Verify shows no refusal wording.
- `Retry-After` from an HTTP Provider. Only a loopback server sent a 429 with the header. Which vendors send it, in which form and with which statuses, is unverified, and a refusal without it keeps the ordinary retry.
- Workers AI binding: a Reddit thread's Kept comments, Verify through the binding, JSON Mode schema failures, capacity (`3040`), the daily allocation (`3036`), `3042`, `3007` and `3008`, timeouts and cancellation, and the deployed version metadata. Which JSON-mode models other than `@cf/meta/llama-3.3-70b-instruct-fp8-fast` return the Digest schema is unknown.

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
- A malformed `THREADSIFT_PUBLIC_ORIGIN` on the Worker, a TLS-terminating proxy that rewrites `Host`, and an owner key reset that ends the owner's sessions before the callback.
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
- A write that lands between the read and the guarded batch of one request is proven only where a test holds the lock (`lockedWriter`, a second process that holds the database file's write lock). These stay unproven:
  - Accept of a Topic merge. `acceptMerge` writes before it reads, and the guard of the unit batch (`continueMerges`, reached by `sweep` and not by a route) has no entry that places a write inside it. Revision contention on a merge unit needs 50 repeated interferences.
  - A Provider that returns between the refused batch of an overview-gap Accept and its recheck. The recheck is a read, and no lock stops a read.
  - The Paste of an X thread with fewer replies than a thread that another Paste saves after its check.

## Proposals

No run has covered these Proposal cases:

- A Try again button on the old address of a merged-away Topic.
- A deployed Worker, a real Cron Trigger and the first scheduled weekly run on a live Instance.
- A Provider other than Claude Code and Grok Bot, the Worker's model path, and a refusal by a vendor.
- The CPU time of a merge unit on a deployed D1.
- The quality and cost of the Proposals on a real library. The runs so far used planted contradictions in libraries of 8 to 715 Items.
- The Proposals page on a real phone.
- The stale and lost-claim orderings of the disagreement store batch in a live run. Tests run those conditions against a real database.

## Access, HTTP and screens

- Not verified: Highlights with the phone's own selection menu (iOS Safari, Android Chrome), the Highlight popover read by a screen reader, and Highlights in Firefox and WebKit.
- The shared assertive announcement has not been run with NVDA, JAWS or VoiceOver. Check a Paste failure and a refused form submission with each reader.
- A request body well over 64 MiB on the container, or one that crosses a proxy. The 413 carries `Connection: close`, and RFC 9112 section 9.6 warns the client can get a reset before it reads the answer while it is still sending. Only bodies of exactly 64 MiB and of 64 MiB plus one byte on loopback ran, and each client received the 413.
- Not run by the gate: a late `signed-out` answer to a session check does not close the library after the owner signs in, and a failed Revoke keeps its question open with its alert. Both need a response that Playwright holds until a later action finishes, and no smoke file holds a response.
- Not run by the gate: the browser entries kept per database ([Data model outline](data-model-outline.md), The Note). After Sign in the Reader shows a stored Note draft and keeps new text even when the session answer comes late, and a late answer of an earlier database in one tab keeps the draft another tab stored for the current one. A run needs `GET /api/session` held by a Playwright route, and no smoke file holds a response. Both cases ran by hand on 2026-11-28 against a container target on loopback.
- Not run by the gate: the Reader's reading place while its restore still waits for the fonts ([Web app](web-app.md), the reading place). Space on the bar's Back, or a key in the Note field followed by Back, closes the Reader and keeps the stored place instead of saving the top. A wheel scroll during the wait stays where it is when the fonts settle, and is saved when the Reader closes. A run needs the font requests held open, and no smoke file holds a font request. One run on 2026-11-24 on the container target, in a phone-sized Chromium with the font requests held, showed each case.
- Not verified: the gap between the Look answer and the list answer on Cloudflare. The measurement in [Decisions and evidence](decisions-and-evidence.md#timing-of-the-look-read-beside-the-list-read) ran the local Worker, which is workerd with a local D1 on the same machine, so it holds no network time between the browser and Cloudflare or between the Worker and D1. There the Look answer finished within 1 ms of the list answer in 78 of its 80 loads. On Cloudflare the gap between the two answers could be larger. To check the gap, load `/` on a scratch Worker Instance that holds 60 Items, and compare the end of the Look answer with the end of the list answer. That check shows the gap between the answers, not how much earlier the first row would appear without the wait.
- The look settings: a `localStorage` that refuses access with a `SecurityError`, and `100dvh` on a real phone (Playwright's mobile emulation draws no browser toolbar, so it cannot tell `dvh` from `vh`).
- Layout shifts that the [layout shift sweep](../testing.md#layout-shift-sweep) still finds, or that no flow of it reaches:
  - The Paste card grows from its reading face to its failed face, about 106 px, when Try again and Dismiss appear, and its address moves 18 px.
  - A pasted link's failure line still adds height when its message is longer than the network failure's, for the GitHub token refusal, for every X failure and for a Digest failure.
  - A Settings field message or field status that wraps adds its extra lines and moves what is below it. The scope error of Create token and the error of the model choice list take no room until they show. Bot setup keeps no message line under its Grok Bot fields, so its Save moves when a message appears.
  - On the Highlights page from 760 px wide, a search long enough to wrap the count moves the list.

## Export and Restore

### Export

- The V8 fault behind the loop-free `fitting` in the Export slice code. The cause is shown only by flags on Node 26.13.1 (`--no-maglev` and `--no-maglev-loop-peeling` remove it, [Export entry count on Node 26.13.1](decisions-and-evidence.md#export-entry-count-on-node-26131) lists the flags that do not). No standalone case reproduces it, it is not reported to Node or V8, and the Worker target's runtime (workerd) and newer Node releases were not checked. `recordEntries` and `completeLines` have the same counting shape; a comparison of both with a reference on random inputs, run in one process with the Export and Restore core tests, gave the same results under both flag sets, and no wrong result was found.
- On a deployed Worker: a slice at the 8 MiB budget (the largest slice run was 3.9 MB), so the CRC-32 time over 8 MiB, the memory of a slice under the 128 MB isolate limit and the subrequest count of a slice are open. The Workers invocation metric counts `fetch` calls and not D1 or R2 binding calls, and Workers observability reports no memory figure.
- A browser saving a zip of several GiB from `GET /api/export/{id}/download`, the Worker download of a multi-gigabyte zip, a client that disconnects early on the deployed Worker, and a ZIP64 zip made by the whole export chain and not by the zip writer alone.
- The download limit on the Worker near its configured 30,000 subrequests ([Limit of the download on the Worker](export-backup-and-restore.md#limit-of-the-download-on-the-worker)). A download of S slices reads 2S + 1 R2 objects and makes Q D1 queries, 2 unless the request runs the reseal of `resealedOnce`, so 30,000 fits 14,998 slices while Q is 2 or 3 (arithmetic). A scratch Worker on 2026-12-13 stopped after exactly 10,000 R2 reads in one invocation without the setting, and read 25,000 with it at 30,000. Not measured: counts from 25,001 to 30,000 (a download of more than 12,498 slices), a stop just above 30,000, and Q, which comes from reading the code. Past the limit, the first R2 read that passes it rejects, the zip stream errors, and the download ends before all `zipBytes` arrive (read from `zipStream`). No Export download near the limit ran on a deployed Instance, so the wall-clock time and CPU time of such a download, and what the browser reports when a download passes the limit, are not known. The largest download run on a deployed Worker is 6.1 MB in 4 slices ([Measured runs](export-backup-and-restore.md#measured-runs)). A ready Export of 14,998 slices whose zip averages more than about 3.18 MiB for each slice, ZIP headers included, passes `RESTORE_MAX_BYTES` (50 GB) and shows the warning for a zip larger than a Restore takes. A slice that `EXPORT_SLICE_BYTES` closes holds about 8 MiB (arithmetic, not a run).
- The Backup warning for a zip that a Restore refuses ([A zip larger than a Restore takes](export-backup-and-restore.md#a-zip-larger-than-a-restore-takes)) leaves out the byte limit of the central directory in `restoreDirectoryLimits`, because the ready status carries no directory size. A zip under both entry limits whose central directory passes that limit gets no warning, and the Restore refuses it in the check phase. No run measured how many entries such a directory holds. On Cloudflare the entry limit refuses such a zip first, because 100,000 records reach 256 MiB only above 2,684 bytes each. At the container's 2,000,000 entries, 256 MiB leaves about 134 bytes for each record of `centralRecord`: 46 fixed bytes, 12 bytes of ZIP64 offset for an entry past 4 GiB and the entry's name, so the names would have to average about 76 to 88 bytes (arithmetic, not a run).
- The `Content-Length` of the Export download on a deployed Worker. The Worker target pipes the zip through a [`FixedLengthStream`](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/#fixedlengthstream), so the runtime sends `zipBytes` as `Content-Length`. Both smokes check the header, and their Worker is workerd on the local machine. On local workerd on 2026-12-14, with a zip of 8,030,027 stored bytes, a `zipBytes` of 8,030,127 or 8,029,927 (100 above or below) ended `curl` with exit 18 (bytes missing), and the Worker logged the `FixedLengthStream` error. No run read the header from a deployed Worker, and none measured what the pipe costs a large download there: the download CPU in [Measured runs](export-backup-and-restore.md#measured-runs) was measured without it.
- The encoded size of an ordinary record page. The ordinary pass reads a page whose SQL estimate of its stored cell bytes fits the room left in the slice, takes every line of that page, and checks the slice total only before the next page (`takeRows`, `hasRoom`). The estimate leaves out the field names, quotes, escapes and newline of each JSON line, so a page can take a slice past `EXPORT_SLICE_BYTES` by that overhead, at most one page of `EXPORT_PAGE_ROWS` lines (arithmetic, not measured). The end pass measures each encoded line before it takes it. A per-line fit in the ordinary pass, which moves the cursor, the seen rows and the carried tasks only over the lines it took, would close it.
- An Item whose id is 0 or less, which a format 1 Restore can bring back. Its record and the rows of its child tables are exported, because each record table's first page has no lower bound. The pages of Item notes and files and the walk of the changed Items still start after id 0, so the zip holds no note for such an Item, and when it changes during the Export the zip keeps its earlier record. The format 2 index also holds positive ids only. A run restores the Digest of such an Item from a format 2 zip; no run covers its note or files.
- The end pass counts the AI task references of a changed Item one run at a time, and each ordinary slice that reads Digest rows adds a run. In the local run of [the private budget](export-backup-and-restore.md#unfinished-work-in-an-export), an end slice with 120 runs counted the references of 1 Item before the budget stopped it, so a library whose Export spans many ordinary slices finishes its changed Items slowly. Merging runs would fix it. It is not built, and the memory of the private work on a Worker is not measured.
- About 440 D1 statements for the Item reads of a 40-Item slice, and up to 880 when every Item is read again after a miss, plus the one query for the ids, against the 1,000 queries of one invocation. Each attempt to read an Item also makes one R2 read for each stored image the slice takes, at most 20 (`ITEM_IMAGES_MAX`), and a miss repeats them, so up to 40 for one Item. The memory of a slice is open as well. Joining a slice's `dir` object into its `part` object would halve the reads. It is not built, because the planned library (4,000 Items) needs about 200 to 8,000 reads, under even the default 10,000 subrequests of Workers Paid, which `limits.subrequests` raises. The 200 is 100 slices of 40 Items at 2 reads each, and the 8,000 assumes one slice for each Item. Both are guesses: an Item with more than 8 MiB of images spreads over several slices, so an image-heavy library needs more, and no library's slice count was measured.
- The statement count of an ordinary slice. The ordinary pass counts its D1 statements after each record page and each batch of Items, and `hasRoom` never checks them, so many small record pages followed by 40 Items that are each read twice can pass the 1,000 queries of one invocation. One such slice reaches at least 1,008 (110 pages of `item_tags`, 17 other tables, 1 listing and 880 for the Item reads; arithmetic, not measured). The end pass that can follow in the same invocation starts from the count the ordinary pass kept, which charges 24 for each Item, so it adds no query past 900. One statement budget across the whole slice, checked before each page and each Item read, would close it.
- The reads of a changed Item when another Item's guard miss builds the slice again ([Unfinished work in an Export](export-backup-and-restore.md#unfinished-work-in-an-export)). The slice built again reads the Item without a try, and the restarts the failed slice spent on it are lost, so such an Item can be read more than 8 times. Carrying those restarts into the write that records the other Item's miss would close the second part. It would add an entry to the tally's list of misses for each such Item, and `tally` bounds that list.
- The Items charged for a guard miss ([Unfinished work in an Export](export-backup-and-restore.md#unfinished-work-in-an-export)). The checkpoint's guard runs in the slice's write batch, and the lookup that names the missed Items (`missedIds`, called by `guardMissWrites`) runs later, after the job runner checks that it still holds the job and the slice deletes its objects. An Item whose stamp changes before the checkpoint and returns to the published value before the lookup is not named, keeps its count and can be read more than 8 times. An Item that changes only between the two is charged a try for a miss it did not cause. Deciding the checkpoint and naming the responsible Items from one database snapshot, and carrying the failed publication's tries for those ids, would close it. No run reached either order.
- A stamp that SQLite cannot build. The end pass builds an Item's stamp with SQLite's `json_array` and checks its size only after the read. JSON escaping can take the stamp past D1's 2,000,000-byte limit on a string while the stored title still fits, for example a title of about 1,100,000 characters that each need escaping. Only a hand-made zip can bring such a title in. The read then fails in SQLite, and the Export ends `gave-up` with no zip instead of `replacement-refused` with `stamp`. A very long list of Tag ids and the checkpoint guard, which builds the stamp again, fail the same way. Bounding the stamp's size inside SQL before it is built would close it. A title of 1,100,000 double quotes escapes to about 2,200,000 bytes (arithmetic). No run used D1.
- The file plan of an Item with very many stored files. The plan of an Item reads every stored image key and the whole thread before the slice's byte budget applies, in the ordinary pass and in the end pass. Intake stores at most `ITEM_IMAGES_MAX` images, so only a crafted Restore can make such an Item, and then one Item can use up an invocation. No run measured where that starts.

### Restore

Not verified:

- The units of a zip of tens of GB within the 100,000 entries that Cloudflare allows, on a deployed Worker (each unit outside the undo reads the central directory, so each one gets slower), the R2 reads of one unit, and the D1 query count of the busiest unit against the 1,000 queries of one invocation. Only per-minute counts exist, with at most 395 read and 571 write queries in the busiest minute of a Worker Restore.
- The units of a zip of millions of entries on the container, up to the 2,000,000 it allows.
- The memory of a `files` or `search` unit under the 128 MB limit. The bounds are arithmetic, and `wrangler dev --local` enforces no limit. `RESTORE_ANCHOR_BYTES` (256 KiB) was measured in Node under `--max-old-space-size=128`, not on workerd. The Cloudflare entry limit of 100,000 comes from a local Worker that read the directory alone, so a whole unit at that limit on a deployed Worker is not measured.
- A failed delete of the parts after Start refuses a zip with `too-many-entries`. No check in the repository covers it. The code then still answers 400, logs `restore-start-parts-not-removed`, and leaves the parts to the restore sweep (`cleanRestoreParts`).
- The cost of reading a slice's part on R2. A slice reads its part as a stream from the start and skips to its window, because the file store has no byte range, so a slice reads on average half a part of 32 MiB for 1.5 MB of records.
- A browser uploading a zip of several GiB in 32 MiB parts, a slow link, a failed part, and a part of 32 MiB on a Worker.
- The request body limit of the owner's reverse proxy or tunnel, and an upload above 1 GB through one. No run crossed a proxy.
- A zip over 4 GiB. The core tests run the ZIP64 records of the zip writer and reader with 65,536 entries and with an entry at an offset past 4 GiB, but no run read or wrote that many bytes. A local Restore read a zip made before Digest and AI task pages were read together, at the same database migration. A zip exchanged between published releases remains unverified.
- A comparison of 20 searches and 50 Items with the source. The live proof compared 51 Item documents and 6 images, and no search.
- A real D1 row near the 2,000,000-byte limit of a bound string ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). `RESTORE_BIND_BYTES` keeps a window at 1.9 MB.
- A Restore whose Kept comments total more than 2,000,000 bytes on real D1 ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). `keptBodies` reads the comment bodies apart and `commentPartWrites` chunks them, but no run crossed that size.
- The tab that runs a Restore taking the new library value at a Cancel or a Resume in a browser. Core tests check that the Restore status carries the current value across both changes and that a write with it passes. In a browser, the first test of `smoke/smoke.spec.ts` covers only a run to `done`: the tab that ran the Restore saves a Note in the restored library without a reload, and an older tab's Note save answers 412. `devenv tasks run smoke:worker` and `devenv tasks run smoke:container` run it. No browser check covers a Cancel or a Resume. No check in the repository covers a control answer that arrives after the owner left Settings; a scratch run on the Node target on 2026-12-13 held the Start answer until the Restore was done and saw no status read, no change of the entered library, and a 412 for a Note save until the next visit to Settings.
- After the answer to a Start, a Resume or a Cancel is lost (the request rejects without an HTTP answer), the tab shows the action's failure text and does not follow the Restore, unless it already polls a running one. If the Instance took the request anyway, Settings keeps showing the earlier state, and the tab's writes by id answer 412 until a session check brings it to the restored library: a page load, a 401, or a visit to Settings once the status names the new library. The fix is one owner of the Restore status reads above the Backup section ([Later ideas](../../roadmap.md#later-ideas)).
- That one browser process sees the library value another process wrote under the Web Lock before it takes the lock ([Export, backup and restore](export-backup-and-restore.md#the-backup-list)). HTML leaves storage between processes undefined ([Web storage](https://html.spec.whatwg.org/multipage/webstorage.html#introduction-16)), so a small gap remains. A browser without Web Locks runs the same step unserialized. No run can order the messages between two browser processes, so neither case is verified.
- Which Items of a zip made before `recordsOpenWork` had open work. The zip may report a count but names none. A zero count leaves the actual number unknown. The owner can paste each link that needs another read.
- A captured page of about 1,000,000 bytes (`PAGE_BYTES`) as `pending_page` on real D1. The Item insert binds the JSON array of the unit's records once, and a record above `RESTORE_BIND_BYTES` is bound column by column. The page is parked by a separate statement that binds the same records once more. No run has measured either statement against the 2,000,000-byte limit of a bound string. No permanent test covers the round trip of `pending_page` through Export, Restore, a second Export and Try again; scratch runs covered it on the Node target only.

Open:

- The directory indexes of `checkedEntries`, `postTextRows` and `fileWindow`. Each builds a set or a map of every entry of the zip's directory, and a format 2 zip can hold hundreds of thousands of small `again/` record files under one entry of `replaced.records`. On Node 26.15.0 with 600,000 such entries, the three retained about 20 MiB, 57 MiB and 28 MiB after garbage collection (`--expose-gc` on a synthetic directory, 2026-12-13). The fix: `checkedEntries` removes each listed name from the bounded set of listed files as it walks the directory, and refuses the names left at the end. `postTextRows` collects the exact names and owners its window looks for, and scans the directory once for those names and for the alternatives of those owners. `fileWindow` resolves the bounded set of paths its rows ask for, and collects the matching entries in one pass, with its page and byte cutoffs kept.
- A part that changes after Start. `storePart` writes a part before its guarded update, and keeps a write that lands while the Restore holds its parts. Two uploads of the same part of one Restore can carry two different zips of equal length. In format 2 the first zip can replace one Item and the second another. If the second lands after the tables phase skipped the ordinary row of the Item that the first replaces, the next unit reads the second zip's index. The winning row of the second Item then repeats the key of its ordinary row, which is already restored, and is dropped, and no row of the first Item is left to read. The Restore ends without that Item. It was traced by reading, and no run staged it. The fix is the one for files under keys of their own per Restore ([Later ideas](../../roadmap.md#later-ideas)), extended to upload parts: each upload attempt writes its parts under keys of its own, and Start freezes the parts it accepts.
- A part that a retried upload replaces between Start's entry count and the start batch. Nothing ties the start batch to the bytes that Start counted, so a zip whose directory now lists more entries than the install target allows can start. The check phase reads the directory again with the same limit and ends the Restore `failed` with `too-many-entries` before it writes a record. By then the start batch has ended a running Export and deleted the AI tasks that no Digest names, as it does for any zip that fails its check. In the other order, a replacement that brings the directory within the limit lands after Start has refused the zip and deleted its parts.
- A zip whose end records Start can already read as refused for another reason, such as a central directory above the byte limit or end records that are not a zip, still reaches the start batch. Start refuses only an entry count above the limit. The check phase then ends the Restore `failed` with `not-a-zip` before it writes a record, after the start batch has ended a running Export and deleted the AI tasks that no Digest names. Refusing those zips at Start as well would move the existing `not-a-zip` refusals out of the check phase, where the Restore check tests expect them.
- An older Restore unit that starts a file operation after a newer Restore's first cleanup, on Cloudflare. workerd's `performance.now()` is the wall-clock `Date.now()`, so the unit deadline and the 2-second fence there narrow this window and do not close it ([Cancel and resume](export-backup-and-restore.md#cancel-and-resume)). It stays open until each Restore writes its files under keys of its own ([Later ideas](../../roadmap.md#later-ideas)). No run has checked the guards on a deployed Worker.

Accepted until each Restore writes its files under keys of its own ([Later ideas](../../roadmap.md#later-ideas)):

- A delete of an older Restore's first cleanup or of its undo that is already in the container's file store when a newer Restore starts its first cleanup. The Node file store locates each file and then removes its path, and nothing ties the removal to the file it located, so the delete can remove the file that the newer Restore wrote at the same key. No run staged it.
- The X withdrawal's immediate delete. After the withdrawal batch commits, the Daily check checks that no row names the withdrawn keys and that no Restore holds the library, then deletes the keys. A Restore that starts and brings the same key back between that check and the delete loses the file. Deleting only the withdrawn keys leaves a narrower window than deleting the Item's folder would, and it does not close the window. The delete stays immediate, because the file sweep would keep the X content in the file store for about one minute per 100 keys under `items/` ([Database and search, Files](database-and-search.md#files)).

The Restore checks only the CRC-32 and local header name of the Item note, image and post text entries, not their content.

A cancel leaves `log_start`, so the Log keeps the date the restored library began.

A Restore whose tables phase ran on an earlier version already replaced the Reddit setting, so a Cancel after the upgrade cannot bring back the setting the Instance had before.

## Threadsift bot, Share target and bot script

- Not run by the gate: the `failed` answer when `mark` cannot read random bytes. No core test exercises it. On 2026-11-21, a local run of `unshare -rm sh -c 'mount --bind /dev/null /dev/urandom && bash bot/scripts/threadsift.sh mark'` printed `failed` and `no random bytes` and exited with status 2. The `check` job leaves the setup action's `unprivileged-userns` input at its default of `false`.
- Not run by the gate: the bot script's update path (`update`, the install, a refusal, `notice`, `skill-staged` and `skill-saved`). The install fetches from raw.githubusercontent.com, which a core test may not reach, and a listener that stands in for it is a fake. On 2026-11-29, a local run used a copy of the script with `RAW` set to a loopback listener and `--proto =https` removed ([Extension and Threadsift bot](extension-and-threadsift-bot.md#self-update)). It showed each answer:
  - `staged <tag>` from `skill-staged` and `ok` from `skill-saved`, after `bookmarks-cursor` installed a newer expected release.
  - `refused <tag>` from `update auto` for a release whose `SKILL.md` or routine file did not match its hash line, then `refused <tag>` once from `notice` and `none` after it, also after a second refusal of that tag.
  - `failed` from `update auto` for a hash list with an eighth name, and `waits <tag>` for a tag the listener answered with 404 and for automatic install off. `notice` printed `none` after each.
  - `older <tag>` for an older expected release, from `update auto` and once from `notice`. `update` with no word then installed that release.
  - `routines <tag>` once from `notice`, after an install whose routine prompt differed from the one in the installed `setup.md`.
  - `current <tag>` or `older <tag>` from `update auto`, with no fetch, when `VERSION` changed to the expected tag or a newer one while the listener delayed its answer.
  - Status 143 within a second and no process left, after a SIGTERM during the report that follows a refusal.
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
  - A reopened caller job has no failure that repeats for the same content. Corrupt `pending_digest` in a scratch database so `attemptCaller` throws, run the job through exhaustion and count the Digest jobs `closeJob` reopens over several sweeps.
- [Lint and format](lint-and-format.md): VoiceOver in Safari drops list semantics from a list with `list-style: none` unless the element carries the role. Open a page with `<ul style="list-style:none">` in Safari with VoiceOver on and check whether it announces a list.
- [Testing](../testing.md#browser-smoke), Images: the image prune of `container:build` removes labelled images that no tag points to and no container uses, and never an image that carries a tag, even when two tags share an image ID. An image a container still used at a build stays untagged until a later build runs the same prune.
  - First check: build two images from a one-line Containerfile with `--label io.threadsift.smoke=true`, give the second a second tag with `podman tag`, remove the first one's tag with `podman untag`, run `podman image prune --force --filter label=io.threadsift.smoke=true`, and compare `podman images -a` before and after. The untagged image goes and the image with two tags stays.
  - Second check: start a container from the old image, rebuild the same tag, run the prune of `container:build` and look for the untagged image in `podman images -a`.
- [CI, releases and rollback](ci-releases-and-rollback.md): Nix makes 5 attempts at a throttled download by default before the job fails ([`filetransfer-retry-attempts`](https://nix.dev/manual/nix/2.36/command-ref/conf-file.html#conf-filetransfer-retry-attempts), Nix 2.36.0 manual; the pinned `install-nix-action` installs 2.36.0), and a retry wrapper on the same address would only hide the throttle. Run the gate cold on a pull request with the cache deleted, with and without a retry wrapper, and compare the 429 counts.
- [CI, releases and rollback](ci-releases-and-rollback.md), Releases: no tag has run the `plan` job, the moving image tags or the GitHub Release steps. Check on the first release candidate tag that `release` and the moving tags stay and that a prerelease is published, and on the first stable tag that each tag moves, that the draft lists every file before it is published, and that the release carries the Latest mark. Check on the first release candidate tag too that the `plan` job fails while the bot tag that `SKILL.md` pins is not on `origin` (`tools/bot-release.sh published`), and passes once it is.
- [CI, releases and rollback](ci-releases-and-rollback.md), Extension stores and Store status: no run has made the `extension` job attach the three Extension files or submitted a version to either store. The manual dry run of 2026-12-05 (run 47502137753) signed in to both stores and read each store's state. The refusal check of 2026-12-07 is in [Extension in real browsers](#extension-in-real-browsers). Check on the first release candidate tag that the prerelease carries the three files and the `stores` job is skipped, and on the first stable tag that both stores list the version as submitted.
- [Fetchers](fetchers.md): every primary limit GitHub documents is per hour, which is why `MAX_COOLDOWN_MS` is one hour (list each primary limit's period in the REST API rate limits docs).
- [The Pin of a disagreement](../wiki.md#the-pin-of-a-disagreement): the reason on a disagreement Pin is the agent's own sentence and cites no Item text beyond what the agent wrote. On a real Instance, select `from_name` from `pins` where `kind = 'items-disagree'` and compare it with the Summaries and titles of the two pinned Items.
- [The library wiki](../wiki.md): joining the Related Item candidate terms with AND would match almost nothing, which is the reason for OR. Run the related-candidates query joined with AND over a seeded library and compare the counts with the OR query.

## Product

The hosted price, and whether it includes AI, are not decided ([Hosted product](../../roadmap.md#hosted-product-after-the-first-release)). Three points of X's developer terms have no published answer: whether a Digest and a Topic page overview must go when their post is deleted on X, whether a shown X post needs a lookup first, and whether a public demo of other authors' posts fits pay-per-use ([Decisions and evidence](decisions-and-evidence.md#x-developer-terms)). The first two are risks wherever an Instance stores or shows X content. The owner's forum post of 2026-11-27 asks where a pay-per-use developer sends a use case that names the step that sends post text to a Provider for a Digest. It was not public on 2026-12-05, so X has not answered it. The Digest of an Item read through the X API does not wait for the answer ([Decisions and evidence](decisions-and-evidence.md#x-developer-terms)).
