# Decisions and evidence

This page holds the reasons behind product decisions and the measured or sourced facts that the code does not record. A fact here carries the command, address or source that shows it. [Open items and unverified claims](open-items-and-unverified-claims.md) holds a fact no run has proven.

## Product decisions

- **Name.** Threadsift was picked from 26 checked names for free `.app` and `.dev` domains and no app or real repository of the same name.
- **Licence.** AGPL-3.0-only, so a rival hosted copy must publish its changes. A licence check reads `pnpm licenses list --dev` as well as `--prod`, because the web assets ship the font files of the Fontsource packages, which are development dependencies.
- **pnpm on Node, not Bun.** Vite, oxlint, Playwright and wrangler run on Node anyway, so Bun would be a third runtime to test.
- **Build or adopt.** The app is its own. Karakeep, Linkwarden, Shiori and Raindrop were rejected as the base. Karakeep was the closest, but it crawls the links it is given and has no comment-thread model, so a saved thread would become flat text, and its open issues report blocked Reddit crawling ([#2885](https://github.com/karakeep-app/karakeep/issues/2885)) and ask for saving X threads ([#1468](https://github.com/karakeep-app/karakeep/issues/1468)). Its repository and docs were read on 2026-11-03.
- **A public address.** Grok Bot's MCP connections run on Cursor's servers, so the app needs a public HTTPS address. Only Grok Bot stated this. No xAI doc and no run confirms it.
- **Obsidian.** The Vault mirror is one-way, as Readwise's Obsidian sync is: the owner reads in Obsidian and edits Highlights and Notes in Threadsift.
- **One codebase.** EdgeEver and Open Managed Agents already ship one app on both targets.
- **Export start during a Restore.** The start is refused, not queued until the Restore ends. A paused Restore holds the library until the owner resumes or cancels it, and Cancel empties the restored tables, so a queued Export would zip an empty library. The owner already holds the zip being restored.
- **Token budget default.** The Daily budget of a new agent token (`DEFAULT_TOKEN_BUDGET`) is the maintainer's choice, not a measured value.

## Design review

Impeccable Reviews is a GitHub App in closed beta, and its hosted pull request reviews do not run without per-PR previews. A sign-in to the Impeccable reviews app on 2026-11-19 answered "Paused for maintenance". So Impeccable runs local-only in this repository, and no Impeccable session is renewed, because only a hosted review would use one. The project config's `"telemetry": false` leaves three account features on: the block Impeccable writes into each agent's user rule file, the Pro engine and the fetch of the account's design preferences. The Claude Code and Codex settings turn each of them off with its own variable.

## Search engines

- The Instance answers 404 for `/robots.txt`, because a crawler that `robots.txt` keeps out never fetches a page and never reads its `noindex` rule.
- On Cloudflare the platform can answer `/robots.txt` before the Worker runs: a domain on the Free plan with no `robots.txt` of its own gets Cloudflare's Content Signals Policy, a file of comments that holds no rule ([Cloudflare docs, Managed robots.txt](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)).
- Node's HTTP parser answers a request it refuses with its own 400. Node writes it to the socket before a request exists, so that answer carries no `X-Robots-Tag` ([Node docs, `clientError`](https://nodejs.org/api/http.html#event-clienterror)).
- The platform serves a file of the built web app before the Worker runs, so `workerHeadersPlugin` writes the header under `/*` in `_headers` ([Workers docs, Static Assets, Headers](https://developers.cloudflare.com/workers/static-assets/headers/)). `run_worker_first: true` would let the Worker set it alone, at the cost of one Worker request for each file.

## Canonical numbers

- A path id and each cursor id are read as text through `CanonicalNumberTextSchema`, not with `Number()`, because `Number()` also reads `0x10`, `016`, `16.0`, `+16` and `1e3`, and each would be one more address for a record. A cursor date, saved or posted, is read through the signed form of the same rule (`DateTextSchema`): an Article's posted date comes from `Date.parse` and can be 0 or negative, and a Restore keeps a saved date of 0.
- The OpenAPI generator appends a regex's flags to its text, so `servedDocument` removes them from a served `pattern`.
- A JSON Schema pattern has no flags, so a served regex spells out each case in its character classes. `SentCommentId` does not use the case-insensitive `/iu`, because it would also accept the Kelvin sign and the long s.

## Reddit

Reddit blocks anonymous `.json` (HTTP 403), does not take new API access requests, and its app-registration page says "Remaining public API access will end in March 2027". Its User Agreement forbids scraping without written consent, and its Developer Terms forbid paid use of Reddit data without an agreement.

- A tab the owner opened by hand sends no server traffic to Reddit, and the archive fill sends none either.
- Only a connected account makes the owner's own server request threads from reddit.com, with the owner's own session.
- Readeck's add-on works the same way and still works. Tools that fetch Reddit from a server (Linkwarden, Karakeep) are blocked.

Measurements behind the Reddit fetch:

- On a 671-comment thread in the owner's browser, the page held 100 comment elements, and the `.json` returned 465 comments plus 199 behind `more` stubs. `/api/morechildren` answered 403 even to a signed-in session, so the fill uses permalinks.
- On a 677-comment thread the first `.json` gave 464 comments and 34 stubs. 67 permalink requests, all HTTP 200, brought it to 659 in 51 s (a throwaway account from a home address).
- Arctic Shift returned 661 comments with no `more` stubs for the 671-comment thread in 1.4 s, with no key, from a home address and from a Worker. 24 of the 661 were marked deleted later and are dropped.
- With the owner's account, the container's platform `fetch` got HTTP 200 from a home and a datacenter address. On Cloudflare on 2026-11-25, the Workers `fetch` with the same session got HTTP 200 for a 138-comment thread's `.json` and for `me.json` in 3 of 3 runs, and for one comment's permalink `.json` in 2 of 2 runs, from a throwaway Worker on the owner's Cloudflare account. So both targets send these requests through the platform `fetch`.
- Reddit's `me.json` answered 403 with its network-security page for an altered session and 200 for a valid one, so one 403 does not expire the session. The rule that does is in [Fetchers](fetchers.md) (Reddit).
- Reddit's API documentation gives no maximum for `limit`, so every request for a thread's `.json` sends `limit=500`.
- When Arctic Shift lacks a reply's parent, it puts the reply at the top of its comment tree. The archive fill keeps the parent id, and the Reader groups those replies under one Context stub.

## AI providers

The owner chose `claude-sonnet-5-5` at medium effort for Claude Code and `gpt-6.2-sol` at medium for Codex. The provider comparison tool ([Compare Providers](../testing.md#compare-providers)) ran Digests on 20 Items from the owner's library: 16 X posts, 2 Reddit posts, 1 GitHub repository and 1 article. Every row comes from runs on 2026-11-26 at revision `de5a779`, on one capture with snapshot hash `da7b825cd72a…`. Two runs held every Provider, with Claude Code 2.1.332. Two later runs held only the two Codex Providers, with Codex CLI 0.172.0, because the reserved Codex home was not signed in during the first two runs, whose Codex rows recorded `cli-not-signed-in`.

The median and the longest call cover the calls that returned a Digest. The records stay outside the repository.

| Provider | Model | Effort | Digests | Median call | Longest call |
|---|---|---|---:|---:|---:|
| Claude Code | `claude-sonnet-5-5` | Medium | 40/40 | 5.6 s | 9.0 s |
| Claude Code | `claude-sonnet-5-5` | High | 40/40 | 9.7 s | 19.5 s |
| Claude Code | `claude-sonnet-5-5` | CLI default | 40/40 | 5.6 s | 9.5 s |
| Claude Code | `claude-haiku-5-5` | CLI default | 40/40 | 12.6 s | 29.3 s |
| Codex | `gpt-6.2-sol` | Medium | 40/40 | 12.2 s | 24.7 s |
| Codex | `gpt-6.2-sol` | CLI default (low) | 40/40 | 11.1 s | 19.8 s |

Workers AI bills by use, so its row recorded `workers-ai-credentials-missing` and sent no call. In the first two runs six free OpenRouter models returned 6 Digests across 240 attempts. Of the other 234 attempts, 149 were refused as `provider-busy`, 45 as `cut-off` and 40 as `model-not-found`. Grok Bot has no model field; its row recorded `bot-callback-fixed-to-live-instance` for all 40 records and sent no call ([Compare Providers](../testing.md#compare-providers)). These Providers have no recommendation.

- OpenRouter turns a new key on some seconds after it makes it: up to 17.2 s in 16 runs. That delay is why Connect checks the new key again until it works (`ACTIVATION_WAIT_MS`).
- Anthropic allows "an end user… signing in to the unmodified Claude Code binary with their own Claude subscription" and forbids a third party from offering "Claude.ai login" or routing plan credentials for its users (`code.claude.com/docs/en/legal-and-compliance`). So the hosted product never offers a Claude plan login.

## The hosted product

Comparable hosted services cost $3 to $13 a month (Karakeep $4, Linkwarden $3, Readwise Reader $7.99, mymind $7.99 to $12.99, from their pricing pages). Threadsift's price is not decided. The rules that bind the hosted product are in [the roadmap](../../roadmap.md#hosted-product-after-the-first-release).

## The Grok CLI X reader is removed

The container read X links with the Grok CLI until 2026-12-10. The reader drove grok 1.0.x only: it read `tool_definitions.json` under the run's `GROK_HOME/sessions`, and it passed `--json-schema` and `--disallowed-tools` with 1.0 tool names. Grok Build 2.x (the unified channel, 2.0.15 on 2026-12-10) replaced that CLI. Three facts ruled out a port:

- On a signed-in Grok Build 2.0.15, grok's own X search tool (`x_search`) answered "X search is not available for this account." The account had no SuperGrok or X Premium+ plan.
- Grok Build 2.x refuses `--json-schema`: "outputSchema (--json-schema) does not apply to Cursor-managed inference".
- The only route that read X from grok 2.x was the X API through the account's X connector (`GetDynamicTools` and `CallDynamicTool`). A Grok Build 2.x TUI session of 2026-12-10, read from its transcript and its session database, called the connector's `get_posts_by_id` and `search_posts_all` through `CallDynamicTool` and then ran Shell (`jq`, and `curl` on the post's `t.co` links). That spends X API credit outside the Instance's X API limits and counter. The X API reader already has its own limits and counter.

The owner decided to remove the reader, with no port to 2.x, no fallback, no compatibility branch and no version detection. The migration that removed the reader narrows the `x_settings.reader` CHECK to `auto`, `grok-bot` and `x-api` and turns a saved `grok-cli` into `auto`. It drops the column `x_verifications.cli_attempts`, of which only the CLI path wrote a value, and sets the wait reason `x-reread` of jobs to none, which is what an ordinary retry stores. It also clears the seven Item notes that named the CLI (`cli-not-installed`, `cli-signed-out`, `cli-not-proven`, `cli-unconfirmed`, `cli-usage-limit`, `cli-unreachable`, `cli-failed`), because the Reader's response schema refuses a note it does not know. No Export holds the reader choice, so the migration alone converts it. Restore accepts only a zip of the same migration ([Export, backup and restore](export-backup-and-restore.md#schema-version)), so an older Export that holds the old Item notes is refused with `other-release` and needs no mapping. The fetch job's deadline is `FETCH_DEADLINE_MS` (120 s) for every reader, and its stored claim adds the job engine's margin, as for every job kind.

## X developer terms

Five points of X's developer terms decide how Threadsift may store, show and digest X posts, and only X can settle them. No question went to X through a channel that rules on a use case. The owner's forum post of 2026-11-27 is not such a submission: the forum is no binding channel, and the post is still waiting for moderator approval. The answers below come from X's policy pages and from replies of X staff on X's developer forum, all read on 2026-11-27. Two pages read on 2026-12-05 are dated where they appear under Post text sent to a Provider.

X staff say the forum is not a binding channel: "We can’t approve a use case or give a binding ruling in the forum." In the same reply they name a route for a definitive answer on a changed use case: "send anything you want a definitive answer on through the Policy Support form" ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03; the [Policy Support form](https://help.x.com/forms/platform)). On 2026-11-27 that address opened the Help Center home page with no form, the developer console offered an app no use-case field, only a description of 10 to 200 characters, and the [Enterprise interest form](https://docs.x.com/forms/enterprise-api-interest) offered no budget below 42,000 USD. They also say "There isn’t a separate public policy, compliance, or developer-support ticket queue that reviews Developer Agreement questions for a described use case. This forum is not that channel." ([Which channel can provide a formal determination on the service bureau clause?](https://devcommunity.x.com/t/which-channel-can-provide-a-formal-determination-on-the-service-bureau-clause/273665/2), 2026-08-19). So these answers guide a choice and do not bind X. Where X has published no answer, the hosted product and the public demo take the cautious choice. On a self-hosted Instance the risk stays with its owner.

The table splits the second point in two: a stored post and a shown post.

| Point | Published answer | Choice |
|---|---|---|
| What a deletion on X reaches | No published answer | Hosted X Items are Link-only |
| How current a stored post must be | Answered for stored posts: no check interval, removal within 24 hours of a request | Daily check of stored posts through X's batch compliance endpoint, and Check now ([The daily check](#the-daily-check-of-stored-x-posts)) |
| How current a shown post must be | No published answer | Hosted X Items are Link-only; a self-hosted Instance shows the stored post |
| Post text sent to a Provider for a Digest | Training ban does not cover it; third-party limit applies; X asks that the use case list the step; a self-serve personal use whose app description names it needs no written approval | An Item read through the X API goes to the Provider, because the owner's app description names the step; X has not confirmed it in writing for Threadsift |
| When pay-per-use needs Enterprise | No published end-user threshold | Hosted X Items are Link-only |
| A public demo of other authors' posts | No published answer | The demo shows only the owner's posts |

- **What a deletion on X reaches.** The [Pay-Per-Use Agreement](https://docs.x.com/developer-terms/ppu-agreement) counts as X Content "any copies and derivative works thereof". X has not said whether a Digest or a Topic page overview made from a post must go when the post goes. A forum question about conclusions kept after the post text is deleted got "we’re checking with the team and will follow up in this thread" ([Policy Clarification Request: Private Analysis of Protected X Posts Using ChatGPT](https://devcommunity.x.com/t/policy-clarification-request-private-analysis-of-protected-x-posts-using-chatgpt/279439/2), 2026-10-27) and no answer before the thread closed on 2026-11-21. A question about a private note kept after a deletion got only the general rule quoted under the next point ([Private market research notes from public Posts](https://devcommunity.x.com/t/private-market-research-notes-from-public-posts-app-use-case-guidance/278439/2), 2026-10-16). A self-hosted Instance stores its X Items with their Digests, so there this point is a risk of its owner.
- **How current a stored post must be.** X has answered this. Its [developer guidelines](https://docs.x.com/developer-guidelines) say "Remove content within 24 hours if deleted on X." X staff wrote "This needs to happen as soon as reasonably possible, or within 24 hours of a request from X or the account owner." and "The policy doesn’t set a specific check interval." ([Private market research notes from public Posts](https://devcommunity.x.com/t/private-market-research-notes-from-public-posts-app-use-case-guidance/278439/2), 2026-10-16). Of an app that checks once a day they wrote "Your compliance setup also looks solid: daily batch compliance, removal within 24 hours of a request, and no X content in analytics." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). The choice: Threadsift checks stored X posts once a day, and checks at once on a removal request. The daily check meets the 24 hours that start at a request from X or the account owner. For the 24 hours that start at the deletion on X, X's only published words are the guideline's line and the staff reply that called a daily check solid. The daily check alone does not bound the time from a deletion to its removal at 24 hours, because the batch job reports a delete only some time after X recorded it (Delete latency, below): a post deleted shortly before the job starts leaves the library with the next day's job, a day and the job's half hour later. Check now removes it when it runs, and the Settings help and the guide say that it can wait for a later scheduled run.
- **How current a shown post must be.** X's [Developer Policy](https://docs.x.com/developer-terms/policy) says "If you don’t use X for Websites to display content, then you must use the X API to retrieve the most current version available for display." No published text says whether a daily check meets that line or whether each display needs a lookup first. The hosted product shows no stored X post, because its X Items are Link-only. A self-hosted Instance shows the stored post, and the daily check removes what X removed. That is a risk the owner of that Instance carries with their own X developer app.
- **Post text sent to a Provider for a Digest.** A Digest sends the post's text to the owner's Provider, a third party. Of the ban on training models, X staff wrote "Inference-only labelling with no training isn’t covered by that clause." They added "The Agreement doesn’t say outright that sending content to a model provider for processing is allowed, so if you want certainty, ask for written confirmation" ([Question: classificating and aggregating opinions about AI](https://devcommunity.x.com/t/question-classificating-and-aggregating-opinions-about-ai/278849/3), 2026-10-20). The [Developer Policy](https://docs.x.com/developer-terms/policy) says "You must notify us of any substantive modification to your use case and receive approval before you may begin using X Content for that new purpose." Two replies ask that the step be listed and confirmed. One says "They don’t name inference-only classification. The agreement does restrict giving X content to third parties, so please list this processing step in your use case and let the reviewers confirm it." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). The other says "If you later expand the scope, for example by sending Post text to a third-party model, keeping a raw-text archive, or using the data commercially, let us know and get approval before you make that change" ([Private market research notes from public Posts](https://devcommunity.x.com/t/private-market-research-notes-from-public-posts-app-use-case-guidance/278439/3), 2026-10-16). A newer reply answers a self-serve personal use: an app that sends posts of the accounts its owner follows to Claude or ChatGPT for a summary, after that owner had updated the app's description. It says "As long as you follow our developer guidelines and Developer Policy, no written approval is necessary." ([X-Ai use case](https://devcommunity.x.com/t/x-ai-use-case/279356/5), 2026-11-20). That reply names only the training ban, the ban on inferring sensitive attributes or profiling users, the official API as the only way to read, and the automation rules for write actions. The choice: the use case of an X developer app that reads posts for Threadsift names the step that sends post text to the Provider, and an Item whose thread came through the X API goes to the Provider in every AI task. The owner decided this on 2026-12-05. The decision rests on the X staff reply of 2026-11-20 quoted above: a self-serve personal use whose app description names the step needs no written approval. The description of the owner's app has named the step since 2026-11-27. X has approved nothing for Threadsift. The Pay-Per-Use Agreement counts "derivative works" of a post as X Content, so the rule covers more than the Digest: a Related Items pick, a Topic page overview and the weekly Proposals send an Item's Digest, its Tags or its Summary to the Provider, and they take such an Item too.

  On 2026-11-27 the owner posted on X's developer forum and asked where a pay-per-use developer sends a use case. The post is a question in the forum, which X staff call no binding channel, and no formal approval or submission. Two pages read on 2026-12-05 show where it stands. The owner's forum profile listed the post as pending and no thread existed for it, so it was not public. A notice of the same kind by another pay-per-use developer, posted on 2026-10-27, got the staff answer "We’re checking with the team on the guidance that applies here and will follow up in this thread" and no ruling before the thread closed on 2026-11-14 ([Flaghand: notice of updated use case](https://devcommunity.x.com/t/flaghand-app-33572566-pay-per-use-notice-of-updated-use-case/279374)). The X API reader stays optional: it reads only while an owner has saved a token. X's answer to the owner's post goes into this page when it comes. If X says no, Items read through the X API stop going to the Provider.
- **When pay-per-use needs Enterprise.** The [Pay-Per-Use Agreement](https://docs.x.com/developer-terms/ppu-agreement) says the plan is "designed for hobbyists, commercial prototyping, initial development, early-stage X product integrations, and supporting applications with a limited number of end-users." X staff wrote "there’s no published numeric threshold for “a limited number of end-users.”" ([Does a multi-tenant scheduling SaaS fall under the service bureau restriction?](https://devcommunity.x.com/t/does-a-multi-tenant-scheduling-saas-fall-under-the-service-bureau-restriction-and-what-counts-as-a-limited-number-of-end-users/273470/2), 2026-08-17) and "A solo, early-stage app fits that description. As it grows, X may review your usage and ask you to move to Enterprise." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). X names a route for a formal answer on each kind of question. For whether an app is a service bureau that needs Enterprise, "the Enterprise interest form is the correct starting point, including when you need a use-case / compliance review rather than an immediate purchase." ([Which channel can provide a formal determination on the service bureau clause?](https://devcommunity.x.com/t/which-channel-can-provide-a-formal-determination-on-the-service-bureau-clause/273665/2), 2026-08-19). For a changed use case, X names the Policy Support form quoted above.
- **A public demo of other authors' posts.** X's [Display Requirements](https://docs.x.com/developer-terms/display-requirements) bar the use of "X content to promote any product or service (e.g., by displaying X content in advertising or otherwise displaying X content to imply endorsement of any product or service) without explicit permission from the user." X has not said whether a public demo that shows the posts of authors who gave permission fits pay-per-use. The choice: the public demo shows only the owner's own X posts.

## The daily check of stored X posts

The check asks X which stored posts it deleted, hid or changed, and applies the answer. Three ways to ask were weighed, and the daily check and Check now use two of them.

| Way | What it costs | What it reports | How fast | Verdict |
|---|---|---|---|---|
| Batch compliance job (`POST /2/compliance/jobs`, type `tweets`) | No change of the balance for 10 ids (probe S7) | `delete` (deleted, protected, deactivated, suspended; an author's own delete carries the reason `deleted`), `rehydrate` (edited) and `scrub_geo` | 1,942 s for 10 recent ids (probe S7); 2,204 s and 2,324 s in the delete-latency jobs | The daily check |
| Plain lookup (`GET /2/tweets?ids=`, 100 ids a request) | 0.005 USD for each post X still shows; an error answer costs nothing (probe S3) | A removed post as an error entry; an edit only by comparing text | Within the request | Check now |
| X Activity API `post.delete` | Not billed per event ([event pricing](https://docs.x.com/x-api/activity/event-pricing)) | Deleted posts only | Pushed when it happens | Rejected |

- **Probe S7.** One job of 10 ids (2026-12-05). The total balance read 84.33 USD before the job, at the opening and closing reads of a rerun, and 60 s after the download, so the measured fall is 0.000000 USD. The balance moves in 0.01 USD steps and a billing lag is not excluded, so the price is below 0.001 USD an id and not known more closely. X completed the job 1,942 s after it was created. A separate script polled the job every 60 s after the probe's own run ended: 28 polls answered `in_progress` and the 29th answered `complete`. The download held 2 results of 10 ids, a suspended and a protected author, both as `delete` with the reason. A create while a `tweets` job is active answered 409.
- **Delete latency of the batch job (2026-12-06).** The real runs of the built image (the Instance's own daily job, and two jobs made by hand, ids submitted in the order shown) measured how long after a delete on X the job reports it. Times are UTC. A job of the Instance (id 2129423925721337856), created 03:53:21, 1 min after the owner deleted post A on X at 03:52:18, returned no line (result of 0 bytes). A job by hand (2129433736919797760), created 04:32:20 for 6 ids, returned a `delete` line for the 5 posts deleted 40 to 46 min before it (03:46:08, 03:46:08, 03:48:37, 03:49:41 and 03:52:17, by X's `deleted_at`) and none for post B, deleted 04:30:31, 2 min before it. A job of the Instance (2129454973595316224), created 05:56:43 for post C, deleted at 05:10:40, 46 min before, returned nothing (0 bytes). A job by hand (2129462160019353600), created 06:25:17 for posts B and C, returned both, 115 and 75 min after their deletes. Every line was `{"action":"delete","reason":"deleted"}`, the reason of an author's own delete, with `created_at`, `redacted_at` and `deleted_at`. The jobs took 2,204 s and 2,324 s. So X's record of a delete took between about 40 and 75 min to reach the job in these runs, and it is not a fixed delay: 46 min was enough in one job and not in another. Four jobs and 7 deleted posts are too few for an upper bound. The daily check therefore reports what X has recorded when the job starts, and a deletion made shortly before it arrives with the next day's check. Check now, the plain lookup, saw each deletion at once.
- **The daily check uses the batch job because it costs the least seen and reports edits.** S7 saw no cost, but the balance resolution and a possible billing lag leave 0.001 USD an id as the only bound that was measured, and a job of a whole library was never sent. So the Instance does not count the job at 0: it reserves that bound for each id before a job starts, and counts the measured fall of the balance after it. The half hour the job takes does not matter for a check that runs once a day, and X's own guidance quoted above calls a daily batch check solid. The lag of X's delete record does matter for how soon a deletion arrives (Delete latency, above), which is why Check now exists.
- **Check now uses the plain lookup because the batch job cannot remove a post at once.** It took 1,942 s to 2,324 s in the three jobs measured and it reports a delete only after X has recorded it, 40 to 75 min in the delete-latency jobs. The lookup answers in the same request. It bills 0.005 USD for each post X still shows, so a library of 1,000 stored posts costs up to 5 USD and about 205 USD for 41,000 (guess: a library of 1,000 Items with 40 replies each, before the once-a-day deduplication that X's pricing page calls a soft guarantee). That cost is why Check now has its own limit and stops when the next 100 ids do not fit.
- **The Activity API covers part of the job and needs more to run.** [Its subscription limit](https://docs.x.com/x-api/activity/introduction#subscription-limits) is 1,500 for a self-serve account, and a subscription filters by one user, so a library of more authors than that cannot follow every post. `post.delete` reports deleted posts only: the compliance table also lists a post that became protected, an account that was deactivated or suspended, and an edit ([Batch compliance, Post events](https://docs.x.com/x-api/compliance/batch-compliance/introduction#post-events)). It needs a webhook that is reachable from X or an open stream, which a self-hosted Instance behind a home router does not have.
- **One job at a time.** X allows one active `tweets` job for each developer app ([Job lifecycle](https://docs.x.com/x-api/compliance/batch-compliance/integrate#job-lifecycle)), and two Instances of one owner can share an app and a token. So the Instance adopts an active job only when it carries this Instance's own job name. An Instance that adopted another Instance's job would apply that result to its own library, miss its own posts and mark the day done. A database file copied to a second host copies the name too, so such a copy needs row 1 of `x_checks` deleted. X ends a job `failed` after 36 hours, and its guide says to split the ids by the time range of the posts after such a timeout.
- **One application of the check at a time: a lease claimed in one batch, and a condition on the writes of its holder.** Cloudflare's Cron Triggers page ([Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)) does not promise that two invocations never overlap, and `claimingRun` alone only spaces the starts of two ticks by 30 seconds. Check now also runs from the HTTP route, outside the ticks. So the scheduled tick and Check now take one lease before they apply anything.
  - **The claim.** One `batch()` of two statements deletes the lease rows whose claim time is 16 minutes or more before the claimant's clock (`<= now - 16 minutes`), then inserts the claimant's own `scheduled_runs` row, keyed by a random value, only when no lease row remains. D1 runs a batch in order in one transaction and rolls it back whole when a statement fails ([D1 Worker API, `batch()`](https://developers.cloudflare.com/d1/worker-api/d1-database/)). The installed Drizzle D1 adapter's `SQLiteD1Session.batch` hands the statements to `D1Database.batch()` ([Drizzle's batch page](https://orm.drizzle.team/docs/batch-api) shows PostgreSQL and says nothing about D1), and the Node target runs a batch in one SQLite transaction. Two claimants therefore cannot both end with a lease row, whatever the order of their calls. Only one lease row is stored at a time. A row whose window has ended stays stored, and its holder stays valid, until a later claim deletes it. So a crashed holder's row blocks nothing after its window, but only a claim removes it. A claim made as two calls could: a claimant that had deleted the expired rows and not yet inserted let an older one insert, and its own insert then ignored that row at the edge of the window.
  - **The window.** It is 16 minutes because a Cron Trigger invocation has a wall time of 15 minutes ([Workers limits, wall time by invocation type](https://developers.cloudflare.com/workers/platform/limits/#wall-time-limits-by-invocation-type)). That bound covers Cron Triggers only. An HTTP request has its own rule, and the Node target sets no bound, so a holder can outlive its window. The window is not the guarantee. The guarantee is a condition on the holder's writes: the row of its lease must still exist.
  - **The guarded transitions.** Each of these carries that condition in the statement or the batch that writes it. Each withdrawal batch (a deleted root post, a cut quoted post or follow-up, a dropped reply, a refresh of an edited post) carries it as a guard inside the batch. `progressedRun`, `endedRun` and `recordedRun` (touch time, job id, attempts, reservation and balance) carry it in their own `UPDATE`. The scheduled run's `claimedRun` carries it as a guard in its batch. The increment of the day's Daily check counter (`x_api_spend.check_micros`) carries it too, in `checkReserved`, whose guard in the same batch holds both the room under the limit and the lease row: `reservedBatch` (the scheduled reservation) answers `superseded` and `lookedChunk` (the lookup of Check now) throws the lost lease, and in both a reservation of an evicted holder never lands. A holder that another claimant evicted therefore commits no further withdrawal, moves no cursor, ends no run, records nothing on a run, starts no scheduled run and adds nothing to the counter. A write that is refused leaves the rows as the current holder left them. When the refused write is one that follows a reservation (the reservation's own write, the balance or the job id), the reservation is released. A reservation made before the eviction is released also when the lookup that follows it ends in the lost lease.
  - **What an evicted holder answers.** When a batch of its plan is refused, `appliedResults` answers `held`. When its plan is empty, it sends no batch and answers `applied`; its progress and end writes are then refused. Check now's own queue entry (`claimedRun` of the manual run) and `failedRun` (which ends a run it claimed in the same call, before any lease) take no lease.
  - **The check before a request.** The holder reads that its row still exists immediately before each request it sends to X (the lookup, the balance read, the settlement read after a run ends, and each job call), and before a tick passes from Check now to scheduled work. A read that finds the row gone stops the holder. The read observes ownership at that point and nothing more: a takeover can still land between the read and the send, and a request already sent is billed by X and its cost stays in the day's counter, except where a refused balance write or job id write releases the whole reservation (see "A job created before the eviction"). When the settlement read cannot go out, the run stays ended and the reservation stays in full, so the day's counter overstates the cost until the UTC day ends.
  - **What stays outside the condition.** A batch committed before the lease ended; a request already sent; and a Paste or a Digest that lands between the check's plan and its batch.
  - **A job created before the eviction.** A holder that lost the lease after X created its compliance job, and so could not record the job id, tries to cancel the job (the ownership read stops that request when the row is gone) and releases its reservation in full. This release is the exception to keeping the cost of a request already sent: it also drops the allowance for the opening balance read and for the job, which can have gone out. What X bills and what the Instance counts can then differ, and the counter can understate X's bill (see the open items, "Overlap"). The two refused writes leave different gaps. When the balance write is refused, the holder cannot tell whether its balance read reached X, and X can have billed a read that did. When the job id write is refused, a job exists (the holder created or adopted it), so its delivery is known, and its charge is unknown. The scheduled run stays `claimed` with no job id, and the run's job name is kept across runs. After `CLAIM_STALE_MS` (10 minutes) the next tick that takes the lease claims the run again, X answers the create with a conflict, and `activeOwnJob` adopts the job by its name (see "One job at a time"). The cost is that delay of at least 10 minutes. The job has no uploaded id, and X's price for a job with no ids was not measured (probe S7's balance did not move for 10 ids). A job that X already expired is not active, so the next run creates a new one under the same name. A holder that loses the lease between its reservation and its first request keeps that reservation, because the ownership read stops the request before any write could release it. The day's counter then overstates the cost until the UTC day ends, which can end that day's check with `over-limit` for a library whose need is near the limit.
  - **The clock.** The key names the holder because the claim time cannot: two holders can read the same clock value, and a clock that steps back repeats one. Expiry compares the claim time with the claimant's clock only to end a lease. A clock that steps forward can end a live lease early, and the condition then stops its holder. A clock that steps back keeps a lease live, so a crashed holder's lease can block the check until the clock passes its claim time plus 16 minutes.
  - **Check now waits.** A Check now that finds the lease held records its run as `running` with nothing looked at, and a later scheduled run that gets the lease continues it once the run has been untouched for `MANUAL_STALE_MS` (60 seconds). The lease is held only while a tick or a Check now works. A Daily check that waits for X's job holds none between its polls, so Check now can start then although Settings shows the Daily check as running, and an invocation that stopped without releasing keeps Check now waiting until a claim made 16 minutes or more after its claim time deletes its row.
- **An edited post counts as refreshed through `items.fetched_at`, so a tick that stops partway does not refresh a committed group again.** The check must know which Items its earlier ticks refreshed, and no migration is worth a check that runs once a day. A cursor over Item ids misses an Item that comes to match between two ticks. A newer job id is no proof, because a Paste can open and close a fetch that reads nothing. A run name in `jobs.address` reaches the fetcher plug-ins through short links. `settle` writes `fetched_at` only on an ok read, so an Item whose `fetched_at` is later than the moment the check downloaded X's result was read after the edit, by whoever read it. That moment is stored once in `x_checks.downloaded_at` of the scheduled row. `x_checks.cursor` holds only Check now's last looked id, and a CHECK keeps each column to its own row. An open read counts as well, whether a `fetch` or an `x_verify` (the intake job kinds): a fetch handed to X verification closes before the verified publish advances `fetched_at`, and a tick in between would ask for the same read again. The guarded batch of a refresh group repeats the condition in its update and its insert, because a Paste can finish between the filter's read and the write, and the lease does not serialize Pastes. The edges, an ok read that carries no content and the ordinary X route with no reader ready (it reads nothing and does not advance `fetched_at`, so an Item with a null or old stamp stays eligible once its intake jobs close), are in [Open items and unverified claims](open-items-and-unverified-claims.md) ("Refreshes resume").
- **A withdrawal counts the rows its own batch changes, in that batch.** Each withdrawal batch starts with an `UPDATE` of its run's `removed` and `refreshed` that reads the rows the batch is about to delete or reopen, so the count is computed in the same transaction and the same guard as the withdrawal. A refused batch adds nothing, the counts survive a tick that stops partway, and a row that another writer removed between the plan and the batch is not counted. A refresh group counts only the Items that still pass the eligibility condition that its update and insert repeat, so an Item that a Paste read in between does not count. A withdrawal of an Item counts it when it is not marked `x-post-absent`, or when it is marked and still holds content (an ordinary fetch can mark an Item absent without clearing it), and counts 0 for an Item already withdrawn. The plan selects the Items that way too, so an Item that a fetch marked absent and that still holds content is withdrawn. A cut of a quoted post or a follow-up, and a drop of a reply, first read the Item's rows and its revision, and their batch commits only while the Item still has that revision. When another writer moved it, the read and the batch run again, so the count is of the posts that batch removed. A stored post with no place in the post text (see "A quoted post or a follow-up that X reports gone") still clears the Item. That withdrawal queues its fetch for the Item id that it clears and counts, not for the address, so a replacement Item pasted under the same address in between gets no fetch from it. Counting the plan instead, once at the end of a tick or after each chunk, was tried and failed three reviews: it left out what earlier ticks did, counted what an earlier tick or a competing writer had already done, and every guard added to repair that opened a new window between two writers of one Item. No migration or stored plan is needed, because the run's row already holds the counts.
- **The check has its own limit.** The owner decided on 2026-11-27 that the check's reads never count against the reading limit of the X API reader.
- **`x-post-absent` says that X does not show the post, and `HOLDS_CONTENT` says whether the Item kept content.** A fetch can store `x-post-absent` and keep the saved content, and the withdrawal stores it after it removed everything, so the note cannot tell the two apart. An empty title cannot tell them apart either, because a Link-only Item can have a title. One rule, `HOLDS_CONTENT` (post text inline or in a file, a thread or a repository), decides it for the Daily check, the Today page, Reading progress, a Paste that only fills an Item without content, and the `linkOnly` field of every Item answer, which the List row, the Paste card and the Reader read. A title, an author or a captured page that no fetch has published does not count. The Digest has its own rule, because it asks what a Digest may read.
- **What a withdrawn post removes.** When X reports a post gone, the check takes the broad reading of the Pay-Per-Use Agreement's "derivative works" ([What a deletion on X reaches](#x-developer-terms)): X has not said whether a Digest must go, and keeping it would leave the post's content in the library. So everything the Item holds that is derived from the post goes with it (`derivedWrites`). Other AI tasks hold copies of the Digest: a Topic overview, a weekly disagreement check and the Related pick of another Item were sent its title and Summary. Those tasks name no Item or another one, so they outlive the Item's own tasks. The owner decided that these copies go too. The same batch blanks the Item's entry in the stored `inputs` of each such task and keeps the entry's id, the task, its state and its answer ([AI tasks and Providers](ai-tasks-and-providers.md#the-task-row)). The cut of a quoted post or a follow-up and the drop of a Kept reply remove the Digest through `derivedWrites` as well, so they blank the same entries. [Open items and unverified claims](open-items-and-unverified-claims.md#x-api-reader) lists the copies in `ai_tasks` that stay. A Highlight's passage is the owner's selection of X content, so it goes too, and this is the one removal of a Highlight that the owner did not make. The Note stays, because it is the owner's own.
- **A quoted post or a follow-up that X reports gone is cut out of the Item, with no read of X.** `x_posts` holds one row for the Item's post, for each post of its Quote chain and for each follow-up that the post text holds, with the place of its passage in `items.post_text`. The check replaces the passage of a gone quoted post, which holds the posts that one quotes, with the line that says quoted posts were not saved. It removes the part of a gone follow-up and adds the line that says a follow-up was not saved. It removes the Highlights that overlap the cut and moves the later ones, deletes the stored photos whose address the text no longer holds and the pictures of authors the Item no longer shows, removes the Digest and queues a new one made from the stored content. It takes the Item's title again from the text that stays, and it writes the context of each Highlight it keeps again from that text, so neither holds words of the gone post. A Highlight on the post text goes when its place overlaps a cut passage, and one that stays keeps its place, moved by the cuts before it. The check does not compare the text before and after the cut, and it does not look for the words of a Highlight again, because posts in a row can hold the same words. When two follow-ups open with the same words and X reports the first gone, a comparison reads those words as unchanged, and the Highlight on the gone follow-up stays on the same words of the next one. A post has its place in the Markdown and a Highlight has its place in the text that the Reader shows, so the check reads each part of the Markdown on its own (`heldOutside`) and takes the places only when the parts, one after another, give the text that the Reader shows before and after the cut. The new Digest reads the latest stored thread, and a Highlight on a comment that this thread does not hold is marked as no longer found. The owner decided that a Kept reply that X reports gone takes the same path: the reply is dropped and a new Digest is queued, with no read. The drop of a reply, Kept or not, also removes the `x_authors` row and the stored picture of its author when the Item shows nothing else of theirs. A fetch or an `x_verify` job of the Item that is open when the cut or the drop commits can hold the thread from before X's report and publish the gone post again, so the check closes that job and opens a new fetch in its place. An Item with no open read gets no fetch. A run on the Node target against a loopback stand-in for the X API showed what clearing the whole Item and fetching it again costs: an Item with one Highlight on its own words and one on a reply lost both when its quoted post was reported gone, a second fetch job opened, and the day's X API spend rose from 60,000 to 105,000 micro-USD. On 2026-12-19 the same run with the cut kept both Highlights, opened no job, sent no request and left the spend at 60,000. The place is stored and never looked up in the text for two reasons. An author can type a line shaped like the header of a quoted post, and a Cover that looks for that shape stops at such a line. A line number that the joiner counts differs from the Markdown parser's where the post text holds U+2028 or U+2029, and a Reader that goes by it shows a quoted post without its byline. A post whose row has no place takes the other path, where the check clears the Item and fetches it again: [Open items and unverified claims](open-items-and-unverified-claims.md) lists which rows those are. An Item with a Highlight on its post text takes that path too when the parts do not give the Reader's text, and the same page lists the texts that do not.
- **An X author's picture is a `media` row with its own role and its own cap.** Pictures used to share the 20 places of an Item's images with its photos, and the row of a picture that failed took a place too. A run on the Node target against a loopback stand-in for the X API on 2026-12-19, before the change, stored 15 of the 20 photos of a post chain when its 5 authors had pictures (20 when they had none), and none of the 4 photos of a post whose 20 repliers had pictures. After the change the same runs stored 20 and 4 photos and 20 author pictures, and a picture that answered 404 kept a failed row and took no photo place (photos stored 19 before, 20 after). An author picture is not a photo of the post, so the cap is 20 on its own (`X_AUTHOR_PICTURES_MAX`), and the owner approved it. `x_authors` replaces `threads.x_attribution`, which held the route of the picture as text: a Restore had to clear a route with a regular check of its own, and a route could name a file no `media` row held. The row now references the `media` row, and the Reader builds the route when it reads.
- **No table check on two older tables.** `x_api_settings` and `x_api_spend` carry no table-level check on the check's amounts. The application validates both.

## Full-archive search window

Every full-archive search of the X API reader sends `start_time` set to the post's own time, cut to the second. X's docs say that without it the search returns posts from the last 30 days only: "By default, results return Posts from the last 30 days" ([full-archive search quickstart](https://docs.x.com/x-api/posts/search/quickstart/full-archive-search#step-2-set-a-time-range)), and "If you want to get Posts that are older than 30 days, you can use the start_time and end_time parameters" ([getting historical posts](https://docs.x.com/tutorials/getting-historical-posts-using-the-full-archive-search-endpoint)). A saved post read more than 30 days after it was posted would otherwise get a paid search that reads no replies and no Author thread.

- `start_time` over `since_id`: "At most one of `start_time`, `since_id` may be provided" ([Search All Posts](https://docs.x.com/x-api/posts/search-posts-all)). The docs tie the 30-day default to `start_time` only and say nothing about whether `since_id` lifts it, so the reader sends `start_time`.
- The earliest value: the docs set no minimum for `start_time`. They say the archive starts in March 2006 and the first post is of 2006-03-21 ([full-archive search](https://docs.x.com/x-api/posts/search/quickstart/full-archive-search), [data availability](https://docs.x.com/x-api/enterprise-gnip-2.0/fundamentals/search-api#data-availability-/-important-date)). A post's own time is never earlier, and its replies are never older than it.

## What the X API counter counts

The Instance's counter never counts less than X can bill, so the day and Item limits bound the real charge.

- X bills reads by what they return: "Charged per resource returned in the response" ([pricing](https://docs.x.com/x-api/getting-started/pricing)).
- X does not bill a failed request: "Do failed requests count? No. Only successful responses that return data are billed." ([post cap, FAQs](https://docs.x.com/x-api/fundamentals/post-cap#do-failed-requests-count)). So an answer with a 4xx status counts 0, and so does a request that never left.
- The docs do not say whether a 5xx, a cut answer or a request with no answer is billed. A gateway status can come after X processed the request. These keep the worst case that was reserved.
- A 200 counts the resources it holds only when its body has the shape X documents. A body of another shape may hold billed resources the counter cannot see, so it keeps the worst case.
- The usage and balance endpoints are not on the pricing page, so each read is counted at 0.20 USD unless X refused it with a 4xx.
- A reservation and its charge stay on the UTC day of the reservation. X resets its deduplication at 00:00 UTC ([pricing, Deduplication](https://docs.x.com/x-api/getting-started/pricing)), so a request sent in the moment after midnight is billed on the new day and counted on the day before.

## The library wiki

The wiki follows the [LLM wiki idea](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f): the agent builds the synthesis once, when an Item arrives, and keeps it current. Its rules ([The library wiki](../wiki.md)) answer the known failures of LLM wikis that the gist's comments report: a wrong merge that becomes permanent, human corrections lost to regeneration, and near-duplicate pages from parallel updates.

## Trigger depth on D1

D1 refuses a statement whose trigger programs nest more than 10 levels, with `triggers nested too deep: SQLITE_ERROR`. It counts the nesting when it compiles the statement, so a trigger that never fires still counts. A project that hit it reports the limit of 10 levels and the compile-time check in [QNFO/qnfo-workers issue 4678](https://github.com/QNFO/qnfo-workers/issues/4678). The [D1 limits page](https://developers.cloudflare.com/d1/platform/limits/) (read 2026-11-21) does not mention triggers, so Cloudflare does not confirm the number.

`node:sqlite` has no such limit, so a test on the container does not show it. Local D1 reproduced the error on a design where every subject table cascades from `proposals` and has a trigger back to it ([Data model outline](data-model-outline.md#proposals-and-pins)). A table that cascades from `proposals` while a trigger of its own deletes `proposals` closes a loop that the subject tables multiply. So the subject tables hold the reference to `proposals(id)` with no action, and a Proposal is removed through its subject row.

A change that adds a trigger or a cascade to a table that an Item, Tag, Topic or Highlight delete reaches must run on local D1 with those deletes before it lands.

The triggers that log changes during an Export ([Changes while an Export runs](export-backup-and-restore.md#changes-while-an-export-runs)) sit under every exported table and only insert into `library_changes`, which has no trigger. On local D1 (wrangler 4.173.1, 2026-12-18), with an Export running, the delete of an Item whose Highlight had a Proposal ran through the cascade to `highlights`, the cascade to `highlight_lost_proposals`, the trigger `highlight_lost_proposals_gone`, the delete of the `proposals` row and its change trigger. The deletes of a Tag and a Topic with a merge Proposal each, and of a Highlight with a Proposal, ran too, and `PRAGMA foreign_key_check` stayed empty.

The triggers that raise an Item's revision ([Item revision](#item-revision)) sit under `items` and nine tables that cascade from it, and only update `item_revisions`, which has no trigger. On local D1 (wrangler 4.173.1, 2026-12-19), migration 0016 created them on a seeded database, and with an Export running the delete of an Item ran through its Highlights, a lost-Highlight Proposal, a thread with comments and Related Items in both directions. The deletes of a Highlight with a Proposal and of a Tag and a Topic with a merge Proposal each ran too, and `PRAGMA foreign_key_check` stayed empty.

The five `<table>_gone` triggers leave an `accepted` Proposal, and the tables of Declined pairs cascade from `tags` and `topics` and have change triggers only. On local D1 (wrangler 4.173.1, 2026-12-19), migration 0023 rebuilt `proposals` and created the triggers again on a seeded database. With an Export running, the delete of an Item ran through its Highlight, a rejected lost-Highlight Proposal and two disagreement Proposals. The deletes of a Highlight with an open Proposal, of a Tag in two Declined pairs, of a Tag with an open and a rejected merge Proposal, and of a Topic in a Declined pair with a rejected overview Proposal ran too. The delete of the merged-away Tag of a merge that was being applied left its `accepted` Proposal and its run, and `PRAGMA foreign_key_check` stayed empty.

## Item revision

Every Item answer carries `revision`, one number for everything the Item shows. The open Reader compares it between two reads of its list row and reads the detail again when it differs ([Freshness](web-app.md#freshness)). The other fields of the row cannot stand in for it: a Highlight, a Note or a Related Items pick stored from another browser, a new title of a related Item and the delete of a related Item change none of them.

- **The database raises it, in triggers.** `itemRevisionTriggers` generates them, and a test fails when the database holds other triggers on `item_revisions` than it generates ([Database and search, Migrations](database-and-search.md#migrations)). A writer of a per-Item table then cannot forget the revision. The triggers fire on insert, update and delete of `highlights`, `notes`, `digests`, `item_tags`, `related_items`, `threads`, `media` and `github_repos`, and on an update of any column of `items` except the three below.
- **It is a table of its own, `item_revisions`.** A column of `items` would rewrite, at each change, a row that can hold 1,000,000 bytes of post text.
- **Reading progress does not raise it.** The triggers leave out `items.reading_progress`, `items.read_to_end` and `items.resurfaced_on`. The list row already carries the percent, and a Reader that read again for a percent would read again after each of its own saves.
- **A save in the Reader answers with it.** `POST /api/items/{id}/highlights`, `DELETE /api/items/{id}/highlights/{highlightId}` and `PUT /api/items/{id}/note` answer `itemRevision`, read in the batch that stores the change. The Reader then tells the list row of its own save from a change made elsewhere. Without it the Reader would read the detail again after each of its own saves, and a Highlight removed during a slow read would abort that read and start another. On the Node launcher (2026-12-19), a Reader that kept or removed a Highlight, in the post text and in a comment, or saved a Note sent no `GET /api/items/{id}` after the list read that followed. A Note stored from outside between a removal and its answer made the Reader send one.
- **A related Item raises it too.** The Reader shows the title and the Source of each Related Item. So a change of `items.title`, `items.source` or `items.generation`, and every write of the Item's Digest, also raises the revision of each Item whose Related Items name that Item. The generation counts because a Digest gives the title only while it is not ahead of the Item's generation.
- **`thread_comments` has a trigger for delete only.** A thread copy that is stored or refreshed writes its `threads` row in the same batch, and a Digest that marks Kept comments writes `digests`. The Daily check's removal of one stored reply writes no other row of the Item, so only a trigger on the delete reaches the Reader. It costs one update for each deleted comment: on `node:sqlite` (2026-12-19), the delete of a thread copy of 5,000 comments made 10,000 row changes in 24.8 ms with the trigger and 5,000 in 10.7 ms without it. The delete of an Item with 5,000 comments made 5,003 row changes either way and took 29 ms with the trigger and 16.5 ms without it.
- **The Reader also compares the status and the Digest outcome.** Both follow the Item's open jobs, and a job that opens or closes writes no row that a trigger watches.
- **An Export leaves the table out.** The trigger on an insert into `items` makes the row, so a Restore builds the table again and each revision starts at 0. A restored Item therefore answers another `revision` than the Item it came from. That misleads no browser, because a Restore names the database anew and a browser keeps what it stores under that name.

## Worker HTML cap

The Worker caps the HTML it reads of a page (`MAX_HTML_BYTES`), because a Worker isolate has 128 MB ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). The cap lies between the largest measured page that stayed under 128 MB and the smallest that passed it:

| Page | HTML bytes | Peak above idle |
|---|---|---|
| Bread | 619,662 | 39 MiB |
| Bird vocalization (revision 1380253618) | 866,784 | 58 MiB |
| Tale of Two Cities (Gutenberg 98) | 944,391 | 194 MiB |
| Great Expectations (Gutenberg 1400) | 1,098,188 | 249 MiB |
| Moby Dick (Gutenberg 2701) | 1,450,985 | 287 MiB |
| Anna Karenina (Gutenberg 1399) | 2,222,084 | 1,012 MiB |
| War and Peace (Gutenberg 2600) | 4,039,247 | 1,490 MiB |

Local `wrangler dev` does not enforce the 128 MB limit, so each number is the peak resident memory of the `workerd` processes (`VmHWM`, sampled every 25 ms during one Paste in `wrangler dev` 4.156.0 on 2026-11-06) minus the same measure for a Paste of `https://example.com/` (214.9 MiB). That counts the whole process, so it overstates the isolate. A text-heavy page just under the cap may still pass 128 MB, so Worker memory stays in [Open items and unverified claims](open-items-and-unverified-claims.md).

## X replies kept

The reply cut in [Fetchers](fetchers.md) aims at keeping at least `X_REPLIES_MIN` and at most `X_REPLIES_KEPT_MAX` replies, and [Replies kept](fetchers.md#replies-kept) says where the stored count overrides it. Both numbers are our choice. For the DeepSeek post (`https://x.com/deepseek_ai/status/2121247896918253875`, 465 replies reported) the 80% likes rule alone kept 6 replies, so the minimum brought in the next ones down to the 20th.

## Parse time of a page

The article parser fixture, the HTML documents in the tests and the oEmbed HTML samples reached a maximum depth of 8 elements and 1 image across 19 inputs. The reader's limits (`MAX_ARTICLE_DEPTH`, `MAX_ARTICLE_IMAGES`) leave room for deeper layouts and galleries, because Defuddle's cost rises faster than the input size on both shapes.

`projectText`, `scanMarkdown` and the Reader parse a page's Markdown with `GFM_PLUGINS`. The stock GFM parser takes seconds on one paragraph of many short lines of plain words. `projectText` on about 1 MB of one paragraph (Node 26.13.1, 2026-11-20, load average 5 to 17):

| Page | Stock GFM | `GFM_PLUGINS` |
|---|---|---|
| 20 characters a line, 999,998 bytes | 25.7 s | 1.4 s |
| 80 characters a line, 999,944 bytes | 6.0 s | 0.7 s |
| 200 characters a line, 999,974 bytes | 2.9 s | 0.7 s |
| 1,000 characters a line, 999,998 bytes | 1.0 s | 0.6 s |
| 80 characters a line, 599,966 bytes | 2.8 s | 0.6 s |

The 20-character row is `projectText` on 47,619 lines of `lorem ipsum dolor si`.

### Cause and the two guards

The cause is `micromark-extension-gfm-autolink-literal` 2.1.0, which tries its construct at every word start. Each failed try leaves a new `data` token next to the one before, and `resolveAllText` (micromark 4.0.3) merges each such run with `events.splice`, which moves every later event of the paragraph. A counter around `Array.prototype.splice` saw 4,000 splices move 80,004,000 events for 4,000 lines of 20 characters, so the cost grew with the square of the lines.

`DATA_RUN` leaves no run to merge. It ends a token where micromark's `initializeText` does, and a micromark update that changes that rule is not noticed by any test.

Four shapes still cost the square of the paragraph after `DATA_RUN`, because their time goes into the resolvers that run once the paragraph is tokenized. `DELIMITER_OVERFLOW` limits them from `PARAGRAPH_EVENT_CAP` events on. `PostText` and `projectText` must both parse with `GFM_PLUGINS`, or a Highlight's quote stops matching past the cap.

The `[` and `!` keys matter as much as `]`. A `]` that reads as text leaves every later `[` unbalanced, and `previousUnbalanced` in `micromark-extension-gfm-autolink-literal` 2.1.0 then walks the events back to the last unbalanced label at each word start. With only the `*`, `]`, `_` and `~` keys, one paragraph of 900 `[a](b)` links followed by single-word lines cost 166,341 ms of CPU at 250,000 bytes. With all six keys it cost 1,963 ms.

### What the cap does not cover

The cap stops the six delimiters and not the growth of the event list. Line endings and character escapes still add events past the cap, and a lone `[` before the cap stays unbalanced, so the same walk stays quadratic for `"[ "` followed by lines of `a b c d e` (8,637 ms at 125,000 bytes) and for `"[ "` followed by `a\. ` repeated (50,959 ms), within 5 % of the stock parser. Ending that walk means taking ordinary text and line endings past the cap. A paragraph's line endings must stay events: a construct on every code that consumed the rest of the paragraph made `micromark-util-subtokenize` throw `RangeError: Cannot access index 27504 in a splice buffer of size 27504`. These shapes stay a cost of the parser, and no figure here holds for a page that contains them.

CPU milliseconds of one `parse` of one paragraph, without and with the cap (Node 26.13.1, 2026-11-20 and 2026-11-21):

| Shape | Where the time went | 125,000 without | 125,000 with | 1,000,000 without | 1,000,000 with |
|---|---|---|---|---|---|
| `a* ` repeated (closers with no opener) | `resolveAllAttention`, which scans back once for each closer | 16,226 | 501 | over 2,220,000, not finished | 1,808 |
| `a] b` lines (stray `]`) | `tokenizePotentialGfmFootnoteCall`, which walks the events back for each `]` | 9,915 | 1,336 | 1,876,309 | 5,644 |
| `*a* ` repeated on one line (emphasis pairs) | `splice` of `micromark-util-chunked`, once for each pair | 5,079 | 357 | 366,919 | 1,362 |
| `~~ab~~ cd ef ~~gh~~ ij` lines (strikethrough pairs) | `resolveAllStrikethrough`, once for each pair | 1,888 | 523 | 46,780 | 2,308 |
| `lorem ipsum dolor si` lines (plain words) | none; `DATA_RUN` | 501 | 193 | 2,017 | 1,363 |

The plain-words row shows the cap leaves a paragraph with no delimiter alone. The `a* ` run at 1,000,000 bytes without the cap was stopped after 37 CPU minutes, so its cell is a lower bound. The first row is `remark-parse` with `GFM_PLUGINS` on `"a* "` repeated 41,667 times.

A page of about 1 MB with one `*emphasis*` pair on each 80-character line took 2.4 s with `projectText` before the cap and 1.8 s with it.

### Why the cap is 20,000

The owner chose 20,000. The cap counts the entries of the paragraph's text tokenizer when a delimiter begins: 4 for a soft line break, 8 for an emphasis or strikethrough pair, 28 for an inline link and 30 for an image. So 20,000 is about 5,000 wrapped lines, 2,500 pairs or 700 links. Three corpora, parsed with a cap too high to act, gave the largest count at each `*`, `_`, `~` or `]`.

| Corpus | Documents | Largest | 99th percentile | 1,000 or more | 5,000 or more | 20,000 or more |
|---|---|---|---|---|---|---|
| Markdown that people wrote: this repository's, the READMEs and changelogs under its `node_modules`, and those of other repositories on the machine | 957 | 804 | 522 | 0 | 0 | 0 |
| HTML reference pages (Python, PostgreSQL, SQLite, Nix, OpenSSL and zsh documentation), converted to Markdown by `readArticle` | 868 | 24,152 | 5,648 | 41 | 9 | 2 |
| Conversational prose in 1,268 text blocks, a stand-in for comments | 1,268 | 954 | 806 | 0 | 0 | 0 |

The 9 converted pages at or above 5,000 are index pages that turn a list of 490 to 6,702 links into one paragraph, and OpenSSL manual pages whose synopsis paragraph holds about 1,000 `*`. The corpora held no Reddit posts or comments, no X posts and no news articles, so how often those reach a cap is not known. A saved page is denser than Markdown that a person wrote.

CPU seconds of one `parse` of a 1,000,000-byte page made of paragraphs of one size, the highest of a sweep from 1,000 to 160,000 bytes a paragraph, for four shapes (the sweep ran with the first four keys):

| Cap | `a* ` | `a] b` | `*a* ` | `~~ab~~` lines |
|---|---|---|---|---|
| 5,000 | 7.6 | 8.1 | 7.2 | 4.7 |
| 10,000 | 14.1 | 15.2 | 6.9 | 4.4 |
| 20,000 | 24.4 | 24.2 | 8.6 | 4.6 |

The cost of these shapes grows in proportion to the cap. At 5,000, 9 of the 868 converted pages show raw Markdown after the cap and the shapes cost at most 8.1 s. At 20,000, 2 of 868 do and the shapes cost up to 24.4 s, which keeps more converted pages whole at the price of that cost.

A parse below the cap is the parse without the construct. A differential run compared the mdast and the hast, positions included, of the stock parser and of the cap on 471,958 documents (random strings, Markdown fragments, longer and inline-only documents, and 958 Markdown files). No document below the cap differed, and each of the 20 inline documents that reach it does. A copy of the cap set to 5,000 differed on 111 of 300 inline documents that stay below 20,000, so the corpus catches a wrong cap.

## Cover text window

The source window of 4,096 code points (`COVER_SOURCE_WINDOW`) and the cover limit of 640 visible code points (`COVER_CHARACTERS`) are estimates for the 16:10 card. The server projects the Markdown before it sends the list, so HTTP, MCP and the Grid receive the same visible text. On a local Node run, projecting 50 link-heavy windows took 173 to 190 ms after warm-up and reduced 204,850 source bytes to 32,000 text bytes before JSON encoding. Each window held copies of `[Room notes](https://example.com/manual) for the next rehearsal. ` repeated to fill it.

The window comes from the Item's own text: the list query reads the first 4,097 code points of `items.post_text` when the text is stored in the row, and the first post-text search part when it is stored in a file (a text over 1,000,000 bytes, `INLINE_TEXT_BYTES`). The search parts cannot stand in for the row, because the search cut can leave a short first part (a text of `「`, 170,000 `山` and `」` has a first part of one character, and so does any text whose first word crosses the 125,000-unit boundary after a short opening) and its stored body of a word over 125,000 units lacks the word's default-ignorable characters, so a Persian text with U+200C would lose it on the Cover. Joining the first parts also reads far more: the index `search_parts_item` covers `item_id` alone, so a join of the first 20 post-text parts visits every search part of the Item. On 2026-12-16 a page of 51 Items with 2,000 comment parts each (SQLite 3.54.0, Python `set_progress_handler` counting every VM step) took 37,769 steps reading the first part, 549,861 joining the first 20 and 36,749 reading `items.post_text`. A text kept in a file keeps the first-part read, so its Cover is shorter than before when the search cut leaves a short first part: any word that crosses the first 125,000-unit boundary after a short opening moves to the second part, and a word over 125,000 units also loses its default-ignorable characters. A file text of `,,,,`, 124,997 `a`, `,` and prose shows `,,,,` (4 code points) where the previous read showed 640 ([Open items and unverified claims](open-items-and-unverified-claims.md#search)).

## Worker: ports and app built for each request

### Why

Cloudflare's [bindings page](https://developers.cloudflare.com/workers/runtime-apis/bindings/#making-changes-to-bindings) says that "Cloudflare may reuse existing isolates that are already running your Worker" when a deploy changes only bindings, and that "The correct approach would be to create a new client instance for each request." Every port is derived from `env`.

The stale value, shown on 2026-11-20: two `wrangler dev --local` servers each ran a 6-line entry that calls the real `fetch(request, env)` and, for a request with the header `x-no-setup: 1`, passes `{ ...env, SETUP_CODE: undefined }`, as a reused isolate does after a binding change. `GET /api/session` three times (plain, `x-no-setup: 1`, plain) answered `"code":"set"` three times on the entry that kept the ports (`183eceb7`), and `"set"`, `"missing"`, `"set"` on the entry that builds them for each request.

### The cost rule

The owner's rule is to build per request when the build adds at most 5 ms of CPU per request, half of the 10 ms of the Workers Free plan, the smallest per-request CPU limit on Cloudflare's [limits page](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). That page puts the average Worker at about 2.2 ms. The decision rests on the bindings guidance and the stale value above, and the bound only checks that the cost stays small.

### Measured cost

Two tools measured it. Both started a baseline and a candidate Worker side by side with `worker-local`, sent only GETs of the routes in the tables and called no AI model. The wall-time tool alternated one request to each Worker, 60 warm-up pairs and 400 measured pairs for each route. The CPU tool read `utime` plus `stime` of the `workerd` processes from `/proc` around 1,500 sequential requests (375 for `GET /api/openapi.json`), in 4 rounds.

The tools live in git history at `a155b0fb`. To measure again, restore them in a throwaway worktree with `git restore --source a155b0fb -- 'tools/worker-build-cost-*.ts'`, because a run writes temporary Worker entries and Wrangler configurations into the checkout. Then run `node tools/worker-build-cost-wall-time.ts --baseline <ref>` and `node tools/worker-build-cost-cpu-time.ts --baseline <ref>` in the devenv shell after `pnpm run build`. They run on Linux only, one run at a time on the machine.

Wall time, 3 runs on 2026-11-20 against `4cc5f0d4` (Node 26.13.1, 16 cores), each with a 1-minute load average under 8 at its start and end. Each cell is the median of the 3 run medians, with the lowest and highest run in brackets. The tail columns are the p95 and p99 of the per-pair difference, which holds the noise of two requests. The static page, which no change reaches, shows how large that noise is.

| Route | Baseline median, ms | Added, ms | Added, share of baseline | Added p95, ms | Added p99, ms |
|---|---|---|---|---|---|
| `GET /api/session` | 8.53 | 2.03 (1.79 to 2.45) | 23.8 % | 9.33 (5.23 to 11.27) | 15.84 (11.90 to 17.36) |
| `GET /api/items`, agent token | 11.48 | 2.03 (1.81 to 2.21) | 17.6 % | 7.76 (7.10 to 9.95) | 16.99 (10.50 to 19.48) |
| `GET /api/openapi.json`, agent token | 49.58 | 1.00 (0.95 to 2.00) | 2.0 % | 17.41 (17.03 to 18.69) | 26.16 (24.01 to 30.12) |
| `GET /` (the assets serve it, no Worker code) | 4.69 | 0.00 (-0.09 to 0.01) | 0.0 % | 3.03 (1.86 to 3.47) | 5.79 (3.56 to 5.84) |

CPU time, 3 runs against `4cc5f0d4` under the same load rule, in ms of CPU per request, the median of 4 rounds in each run. Each cell is the median of the 3 run values, with the lowest and highest run in brackets:

| Route | Baseline | Added | Added, share of baseline |
|---|---|---|---|
| `GET /api/session` | 6.50 | 2.41 (0.64 to 3.17) | 37 % |
| `GET /api/items` | 8.99 | 3.37 (3.29 to 5.75) | 38 % |
| `GET /api/openapi.json` | 55.73 | 3.09 (3.09 to 3.81) | 6 % |

The median added CPU is under 5 ms on every route, and the highest single run, 5.75 ms on `GET /api/items`, is above it. On `GET /api/session`, the cheapest route, the added CPU is 37 % of the request's own CPU.

- The CPU figures depend on the load of the machine. The same tool at load average 14 to 55 gave +9.4 and +14.7 ms on `GET /api/openapi.json`, and a run at load 7 to 9 gave +5.6 ms.
- The counters include every `workerd` thread, which Cloudflare's CPU meter may leave out, so they err high.
- Local D1 has no network wait, so the shares overstate what the owner sees from a browser.
- One sequential client ran on a shared machine, and no deployed Worker was measured.

### Where the cost sits

A new app builds its Hono router matcher on its first request (`buildAllMatchers` in the RegExpRouter of hono 4.13.18), so the cost is more than `createApp` alone. A queue message or a Cron run builds the ports only.

The same two commands with `--candidate` set to an entry that builds the ports for each request and builds the app once for the isolate give, against `183eceb7`, a wall-time difference of 0.00 (-0.21 to 1.19), 0.22 (-0.71 to 0.75) and -0.78 ms (-0.80 to -0.25) on the three API routes (3 runs), and a CPU difference of 0.20, -2.22 and 0.72 ms (1 run). The negative values show that the build of the ports is below what these runs resolve. A queue message or a Cron run therefore pays well under 1 ms. This is inferred from the HTTP routes, because the tools send no queue message and no Cron trigger.

## Worker startup

Cloudflare gives a Worker 1,000 ms to parse and run its global scope. Wrangler's default bundling puts dynamic imports in the entry, so deferring evaluation still leaves compilation at startup. The custom build gives the handlers and deferred libraries their own modules. The first event loads the handlers and initializes the schemas and tables. Each deferred library loads when a handler first needs it. The CPU and latency cost of those first loads remains unmeasured. [Worker startup limit](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time) and [Wrangler bundling](https://developers.cloudflare.com/workers/wrangler/bundling/)

The `81fff151` baseline profile recorded 494.9 ms of active samples on 2026-12-10. The file `baseline-startup.cpuprofile` comes from these commands after `pnpm run build`.

```sh
WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --outdir dist/worker --outfile dist/worker/worker.bundle
WRANGLER_SEND_METRICS=false pnpm exec wrangler check startup --worker dist/worker/worker.bundle --outfile baseline-startup.cpuprofile
```

- Wrangler's entry import frame held 218.3 ms (44.1%). The generated entry and bundle loaders held another 107.4 ms (21.7%). Splitting the module graph removes the handlers' code from the entry's initial compilation. The entry import frame includes work the profile does not attribute to a source module.
- The bundle source map attributed 75.6 ms to Zod, 13.9 ms to core contracts and 8.5 ms to Drizzle and table declarations. The handler import moves that initialization out of global startup. HTML and extraction libraries accounted for 14.9 ms, and the MCP SDK for 3.2 ms. Their first use now loads their own modules.
- The baseline included 11.0 ms of garbage collection. The ten split profiles recorded 0.0 ms of garbage collection at startup.

On 2026-12-10, Wrangler 4.169.0 measured ten runs per revision on each runtime. The before series used the baseline above. Every upload succeeded. A failed upload counts as a failed measurement.

| Runtime and metric | Before the split, median (range) | After the split, median (range) |
|---|---:|---:|
| Local workerd, `Active` | 595.75 ms (405.2 to 1,357.8 ms) | 6.95 ms (0.0 to 36.5 ms) |
| Cloudflare, `Worker Startup Time` | 352.5 ms (249 to 968 ms) | 0 ms (0 to 0 ms) |

Both local series used `pnpm run build` once for the assets. For each `i` from 1 through 10, run the same command once in each checkout, alternating before and after on the same host.

```sh
WRANGLER_SEND_METRICS=false pnpm exec wrangler check startup --outfile "paired-$i.cpuprofile"
```

Read `Active`, which includes garbage collection and varies with workstation load. With a valid profile, 0.0 ms means the profiler recorded no active sample. [Wrangler startup profiler](https://developers.cloudflare.com/workers/wrangler/commands/workers/#startup)

Both Cloudflare series used `devenv tasks run web:build` once for the assets, then this command in each checkout. Set `label` to the series name and run for each `i` from 1 through 10. The message labels the version. The uploads leave traffic on its existing version.

```sh
sha=$(git rev-parse --short=8 HEAD)
direnv exec . pnpm exec wrangler versions upload --env live --message "startup measurement $label $sha run $i"
```

Cloudflare reports `Worker Startup Time` in whole milliseconds. The uncompressed upload measured 8,736.85 KiB before the split and 8,124.30 KiB after. [Wrangler versions upload](https://developers.cloudflare.com/workers/wrangler/commands/workers/#versions-upload)

`pnpm run build:worker` runs in the gate's `check` job through `ci:build`. It builds the dry-run bundle (`wrangler deploy --dry-run --outdir`), copies that output to a scratch folder under `dist`, and puts an entry in front of the bundle's main module that imports it on request. It loads the folder in local workerd through wrangler's `unstable_DevEnv` with the repository's `wrangler.jsonc`, so wrangler supplies the bindings, the compatibility settings and the module types. After a first request it reads `utime` and `stime` of each `workerd` that is a direct child of the tool, sends the import request, and reads them again. The two values are fields 14 and 15 of `/proc/<pid>/stat`: the CPU of the whole process including threads that have exited, in ticks of 10 ms ([proc_pid_stat(5)](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)). With wrangler 4.169.0 and this `wrangler.jsonc`, wrangler starts two `workerd` processes and does not say which one runs the Worker, so the check adds up every `workerd` that is a direct child of the tool, and the figure includes the proxy's work for the request. The check needs Linux.

The probe requests go to `/api/startup-warm` and `/api/startup-import`, which `assets.run_worker_first` sends to the Worker before the asset binding. The entry answers each with `startup-probe` and the path, and the import request only after `import()` resolved. The tool fails on any other answer, so an asset at the same path, or a path that stops being Worker-first, cannot pass for a measured import.

A run that passes reaches no Cloudflare service and needs no credentials:

- It starts the Worker with `dev.remote: false`, the switch behind `wrangler dev --local`, which disables every remote binding connection ([local development](https://developers.cloudflare.com/workers/local-development/)). The `AI` binding is then present and does not work. The `auth` hook that throws is the one wrangler calls for the remote proxy session. With a truthy `dev.remote`, `resolveDevConfig` signs in (`loginOrRefreshIfRequired`) before it reaches the hook, so the hook guards only the proxy's own auth callback.
- It does not use `createTestHarness`. In wrangler 4.169.0 the harness has no option that turns remote bindings off, and the `ai` binding has no local simulation, so the harness opened a remote proxy session: the gate failed on a runner without a token (2026-12-10), and with a made-up token and a logging proxy the harness sent `CONNECT api.cloudflare.com:443`.
- It passes an empty `build.custom.command`, because wrangler falls back to the build command of `wrangler.jsonc` when the value is absent, and the dry run has already built the modules.
- It sets `CLOUDFLARE_CF_FETCH_ENABLED=false` once when the tool starts. Miniflare otherwise requests `https://workers.cloudflare.com/cf.json` when `node_modules/.mf/cf.json` is missing or older than 30 days.
- It sets `WRANGLER_HIDE_BANNER=true` for the dry run, which otherwise asks the npm registry for a newer wrangler.
- It sets `WRANGLER_SEND_ERROR_REPORTS=false` for the dry run. Wrangler sends an unexpected exception to `https://platform.dash.cloudflare.com/sentry/envelope` when that variable is `true`, and asks in an interactive terminal when it is unset ([system environment variables](https://developers.cloudflare.com/workers/wrangler/system-environment-variables/); [`captureGlobalException`](https://github.com/cloudflare/workers-sdk/blob/wrangler@4.169.0/packages/wrangler/src/sentry/index.ts) in wrangler 4.169.0). `WRANGLER_SEND_METRICS=false` does not cover it.

After an unexpected failure (not a configuration error), wrangler 4.169.0 also asks `registry.npmjs.org` for a newer version to name in its message ([`logPossibleBugMessage`](https://github.com/cloudflare/workers-sdk/blob/wrangler@4.169.0/packages/wrangler/src/utils/logPossibleBugMessage.ts)). No switch turns that request off, and it goes to npm, not to Cloudflare.

Measured on 2026-12-11 with `strace -f -e trace=connect,sendto,sendmsg,sendmmsg` of `node tools/check-worker-build.ts`, inside `unshare --map-root-user --net --mount` (only loopback up, an empty `/run/nscd`, `env -i`, an empty HOME and no `CLOUDFLARE_*` variable):

- A passing run made loopback connections only and no name lookup, with a logging proxy (`HTTPS_PROXY`) that logged nothing and without it.
- With `WRANGLER_SEND_ERROR_REPORTS=true` in the parent environment, a dry run that fails because `dist/worker` is a regular file (`EEXIST: file already exists, mkdir 'dist/worker'`) looked up and connected to `registry.npmjs.org` only. The same run without the tool's setting looked up and connected to `platform.dash.cloudflare.com` as well.

Startup waits once for `reloadComplete`, `buildFailed`, `error` and a rejected `startWorker`, and for the run's deadline, and removes its listeners when the first of them settles. `events.once` alone rejects only on `error` ([events.once](https://nodejs.org/api/events.html#eventsonceemitter-name-options)), while wrangler emits `buildFailed` for a bundler error ([`handleErrorEvent`](https://github.com/cloudflare/workers-sdk/blob/wrangler@4.169.0/packages/wrangler/src/api/startDevWorker/DevEnv.ts) in wrangler 4.169.0). With only `reloadComplete` awaited, a valid entry that imports a missing file ended at the 30 s deadline without wrangler's message. With the single wait, the same entry fails after 277 to 291 ms with `Could not resolve "./absent.mjs"`.

It fails when the median of five fresh runtimes exceeds 80 ms, when one run takes longer than 30 s (`RUN_DEADLINE_MS`, three times the 10 s that `wrangler check startup` allows), when a runtime process is missing at either read or the set of processes changes, and when a counter is invalid, zero before the request, or goes backwards. A run that fails or hits its deadline kills the runtimes it started. SIGINT and SIGTERM, and every other way the tool exits, kill the runtimes and remove the scratch folder. A SIGKILL does neither. The handler's first invocation and its lazy imports fall outside this startup check.

The check reads CPU time because Cloudflare's startup limit is one: a rejected upload says `Script startup exceeded CPU time limit` ([Worker startup limit](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time)). `wrangler check startup` instead sums the wall time between profiler samples, which a loaded host stretches or misses. On 2026-12-10, five `Active` readings of one bundle during a gate ran from 0 to 97.8 ms, with a median of 81.5 ms. Busy loops on the same host never gave a median above 80 ms with either tool (the old one read single values up to 85 ms), so the false failure rests on that one log.

The 80 ms budget is 8% of Cloudflare's 1,000 ms limit and guards against a return to the eager startup work. On 2026-12-11, on a 24-thread Ryzen AI 9 HX 370 in the power-saver profile (CPU capped at 2.0 GHz), single readings of the split build ran from 0 to 30 ms and the medians from 10 to 20 ms, without load, beside 48 busy loops (`yes > /dev/null`), and beside 96 busy loops under `heavy` at a load average of 75 to 90. A static import of the handlers in the entry (`import * as handlers from "./handlers.ts"; const loaded = async () => handlers;`) gave medians of 230 to 250 ms, and a loop of 100,000,000 turns at the top level (`let n = 0; for (let i = 0; i < 1e8; i += 1) n += i`) gave 170 to 180 ms. Beside 48 busy loops the static import read 310 to 350 ms, so contention raises a reading as the clock does. CPU time moves with the clock: a CPU 3 times faster than this one at 2.0 GHz reads the static import at the budget, and one about 2.2 times faster reads the loop there. The ticks make each reading coarse, and the median of five absorbs one stray tick. A local figure is not Cloudflare's, so Cloudflare still enforces its own limit on upload.

Repeat a control: apply the change above to `src/targets/worker/index.ts`, run `node tools/check-worker-build.ts`, and expect exit 1 with the five readings and their median. The same bundle with a plain-text var in `wrangler.jsonc` that the entry reads through `cloudflare:workers` at module evaluation exits 0, as does `pnpm exec wrangler check startup --worker dist/worker/worker.bundle`.

## CPU cost of a slow sign-in verifier

The [owner key verifier](access-owner-login-agent-tokens-mcp.md#owner-login-and-sessions) uses SHA-256 for a randomly generated credential. On a throwaway pull request copy of the Worker on 2026-11-07, a sign-in with scrypt at N=2^15, r=8, p=3 and `maxmem` of 64 MiB used 198 to 211 ms of CPU and 531 to 905 ms of wall time.

## CPU of a fetch job

Measured on a throwaway pull request copy of the Worker (2026-11-07). A fetch job on four pages used 36 to 4,457 ms of CPU. The spread within a page was as large as the spread between pages, so the figures do not isolate Defuddle's share. The largest total is 1.5 % of the Worker's `limits.cpu_ms`.

## Aborted list reads

These runs are the reason for the search typing pause (`SEARCH_PAUSE_MS`) and for whole-token matching instead of prefix matching.

In a local Worker with one saved Item, typing `sqlite` one character at a time started six handlers when each keystroke sent a request. Aborting superseded reads in the browser left one finished request and five marked `net::ERR_ABORTED`, but all six Worker handlers finished. With the typing pause, a local Chromium run against the Node app sent one list request for the six keystrokes.

On Node, a library of 4,000 Items held 88,000 indexed parts, with 1,000 words of post text and 20 comments of 40 words per Item. For 26 distinct one-letter terms, the first-page request took 16 ms and the largest delay of a 20 ms interval timer was 11 ms. Repeating the prefix match for the page and its four facet counts took 12,194 ms and delayed the timer by 12,189 ms. A single-letter search took 11 ms with whole-token matching and 498 ms with repeated prefix matching. A two-letter prefix took 90 ms and 238 ms respectively.

In a separate in-memory SQLite comparison on the same generated vocabulary, evaluating the 26 prefixes once took 7,493 ms. Matching whole tokens took 1 ms. The generated words were all at least three letters long, so no Item matched. Ignoring the one-letter terms took less than 1 ms and returned every Item. Whole-token matching keeps standalone letters searchable. These timings describe the local Node and SQLite runs. Deployed Worker cost remains unmeasured.

## Reloading the library list

A reload of the library list reads from the first page through the loaded edge, one request per page, one after another, so its cost grows with how far the owner scrolled.

On 2026-12-13 a scratch Playwright spec, kept outside the repository, measured one reload in Chromium on the Node target. The command was `THREADSIFT_TARGET=node pnpm exec playwright test -g "one refresh of a deep list"`, with a config that extends `playwright.config.ts` and runs that spec. The spec saved 220 Items, scrolled the List until 200 rows (4 pages of `PAGE_SIZE`) were loaded, dispatched a `visibilitychange` event to start a reload, and counted the browser's `GET /api/items` requests. That run made 4: the first page and 3 cursor pages. On the Instance, in the default order with no search, each request makes one D1 call: the first page's call is a batch of the page query and the filter counts, and each cursor page's call is one page query.

The owner keeps this reload because it picks up changes to the deeper loaded rows and fills the range through the loaded edge. An Item whose posted date changes between two page reads can still be missed until the next reload ([Web app](web-app.md#pages-and-the-cursor)). Two cheaper reloads were weighed:

- A bounded refresh reads the first page again and keeps the deeper rows as they are. A build of it left rows that changed elsewhere stale, out of order or missing. A row that another browser deleted, edited out of the search or moved out of the filters stayed below the first page. A status answer that changed a kept row's posted date put the rows out of order. More than one page of new Items between two reloads left a range of rows that scrolling could not reach. It was rejected.
- A list API that answers the first N rows in one read would make a reload one request. The list contract would need a new parameter and a cap on the database work of one read. It was not taken.

## Concurrent reads in API handlers

A handler starts reads that do not depend on each other together only where a timing run shows a gain on one install target and no slowdown beyond the run-to-run spread on the other. The spread is the range from the lowest to the highest run median. `settledInOrder` waits for every call, so no rejection goes unhandled, and then rethrows the first failure in the order the calls were written, so a caller sees the error the one-after-another code threw. `startedAhead` marks a read that may go unused as handled.

The session route, Check now, the Digest retry, a Paste of supplied content and the daily budget check passed the rule. Two kinds of change failed it, on both targets:

- A read started ahead for a branch that may not need it. Starting `survivorOf` beside the Topic read made a Topic page that exists slower, and starting the signed-in reads before the session check made the anonymous session answer slower. A read starts ahead only on a path that almost always uses it: the session reads start ahead only when the request carries a session cookie, and the budget counts only start ahead because tokens get `DEFAULT_TOKEN_BUDGET` unless the owner clears it. A revoked token or one with no daily budget reads the counts and discards them.
- A read that was already near 0 ms, such as `seal` in `PUT /api/settings/grok-bot` or the form read of `POST /share`. The form read must also stay before the session check: a session revoked while the upload arrives must not save the Item.

On the Node target `node:sqlite` runs each statement synchronously ([SQLite](https://nodejs.org/api/sqlite.html)), so starting two reads together saves nothing there. The gain is on the Worker, where each D1 call is a round trip.

### Measurement

Measured on 2026-12-17 against `62a820a5`, with scripts that the repository does not keep, in the devenv shell. Each run started the baseline and the candidate side by side on one machine, each on its own copy of one database, and alternated one request to each. The Node target ran with `NODE_ENV=production`; the Worker ran with `worker-local`, so workerd and a local D1 ran on the same machine. The library was the seed of `tools/upgrade-rehearsal-seed.ts` with 400 Items, its search parts folded, an owner session and an agent token. No request reached a Provider, Reddit or X. The host was a 4-vCPU Intel Xeon cloud container with Node 26.15.0. The 1-minute load average at the start and end of each run was 0.63 to 1.27.

Each request: 10 warm-up and 100 measured pairs, 3 runs. Each cell is the median of the 3 run medians, with the lowest and highest run in brackets. The difference is the median of the per-pair differences, candidate minus baseline.

| Request | Node, baseline ms | Node, difference ms | Worker, baseline ms | Worker, difference ms |
|---|---|---|---|---|
| `GET /api/session`, signed in | 1.48 (1.47 to 1.48) | -0.00 (-0.01 to 0.01) | 5.87 (5.67 to 6.00) | -0.28 (-0.41 to -0.26) |
| `POST /api/settings/x-api/check`, no X token | 6.59 (6.36 to 6.62) | -0.05 (-0.07 to 0.02) | 11.23 (11.06 to 11.83) | -0.51 (-0.52 to -0.48) |
| `POST /api/items/:id/digest` | 4.12 (4.08 to 4.19) | -0.03 (-0.05 to 0.03) | 10.27 (10.20 to 11.31) | -0.60 (-0.64 to -0.51) |
| `POST /api/items`, a Reddit thread with its content | 11.16 (11.10 to 11.63) | 0.06 (-0.08 to 0.19) | 15.83 (14.45 to 16.29) | -0.79 (-0.80 to -0.68) |
| `POST /api/items`, agent token with a daily budget | 16.62 (16.57 to 17.01) | 0.01 (-0.70 to 0.47) | 10.58 (10.36 to 11.32) | -0.31 (-0.40 to -0.27) |
| `GET /api/topics/no-such-topic`, code unchanged | 1.15 (1.14 to 1.18) | -0.02 (-0.04 to 0.04) | 5.72 (5.70 to 5.75) | -0.08 (-0.10 to -0.01) |

The last row shows the noise between two Workers that run the same code. On the Worker each changed request was faster in all 3 runs, by less than its run-to-run spread. On Node no difference held across the runs. `performance.now()` inside workerd advances in whole milliseconds, so a timing taken inside the Worker cannot resolve these differences; the client timed each request.

Local D1 has no network wait, so these runs understate what a deployed Worker saves for each D1 round trip that no longer waits. No deployed Worker was measured.

Page loads in Chromium 158 at 1440 × 900 px, on the same seed and servers, with 2 warm-up and 10 measured loads of each page per side, 3 runs per target, at a load average of 0.18 to 0.93: no page load changed by more than its run-to-run spread on Node, and on the Worker only `/proposals` read faster beyond it, by 2.10 ms against a 2.00 ms spread. A page load waits about 100 to 200 ms, so the gains of the API table fall inside its noise. On Settings, `GET /api/restore` starts beside the Look read, yet the page's reads end no sooner, because `POST /api/settings/ai/models` needs the AI settings answer and stays the last read. On 2026-12-18, on the seeded README library on Node in Chromium, the median of 9 loads until the last data request was 196 ms before that change and 199 ms after, and 496 and 487 ms with 100 ms added to each request.

## Export entry count on Node 26.13.1

On Node 26.13.1 a `while` loop that counts the entries of an Item that fit in an Export slice returned a wrong `next` after the process had run it for many Items, so the Export ended `ready` without the post text file ([Export, backup and restore](export-backup-and-restore.md), Item notes, images and post text). The core tests of two files in one process (`node --test --test-isolation=none test/export-lifecycle.test.ts test/export-slices.test.ts`) showed it on every run. It did not appear with `--no-maglev` or `--no-maglev-loop-peeling`, and it still appeared with `--no-turbofan`, `--no-opt`, `--no-maglev-inlining`, `--no-maglev-truncation` and `--no-maglev-cons-string-elision`. Logging inside the loop hid it.

## Highlights page order

Measured on 2026-11-26 on synthetic libraries of 1,000, 10,000 and 100,000 Highlights, built with the real migrations through the container's `node:sqlite` binding (SQLite 3.54.0). The statement is the first page of `highlightsPage`, captured from the running code, and each time is the median of 20 runs. Rows read are `meta.rows_read` of the statement's `prepare(...).all()` on the D1 binding that Wrangler's `getPlatformProxy` gives, with the same tables in a local D1 database (wrangler 4.166.0). The numbers cover the page select with no filter and no search. The totals and the counts of the filter groups are separate statements, and a page with a filter or a search was not measured.

| Highlights | Without `highlights_created_at` and `notes_updated_at` | With them |
|---:|---|---|
| 1,000 | 4,323 rows read, 1.64 ms | 215 rows read, 0.34 ms |
| 10,000 | 43,806 rows read, 39.5 ms | 214 rows read, 0.48 ms |
| 100,000 | 438,438 rows read, 395 ms | 215 rows read, 0.35 ms |

At 100,000 Highlights the two indexes add 0.9 % to the database file, and 1,000 inserts took the same time with and without them. The page rows are the same with and without them.

## Reading progress

Each choice below weighed its cost.

- **The measure is the slot's `scrollTop` over its scrollable room.** It needs no knowledge of the Item's parts, and the Reader already reads `scrollTop` for the place. It counts folded comments and the side column as length, so a long fold moves the number when it opens. A measure by text blocks would ignore folds but would need a block count that changes with every comment selection.
- **It is where the owner stopped, not the furthest point.** The place and the line then agree, and scrolling back to the top clears both. The furthest point would show a full line for an Item the owner left open at the top again.
- **It is a column of `items`.** The list already selects the row's columns, so the line costs no join, and the Export carries it. A table of its own would need a join in every list read and a registry entry for one number.
- **Only the percent is shared.** A second browser shows the line and opens the Item at the top. Restoring a second browser to the percent would be an estimate: the fonts, the folds and the lazily loaded comments change the height that the percent was measured on, and the tab's place already restores to the passage by its text.
- **The server keeps no write order.** Two requests of one Item that overtake each other on the network could leave the older value, and an order column would need a second column in the Export and the Restore. The sender keeps one write of an Item in flight instead. The write the Reader sends when the page hides is the exception: the sender aborts the write in flight and starts the page-hide write at once, and an aborted request that already reached the server can still land after it.
- **Read to the end is a second column, `items.read_to_end`, set by the write that stores 100 and never cleared by a scroll.** The percent is where the owner stopped, so it falls back to a smaller number or to none when the owner scrolls up again, and the Today page has to keep an Item the owner finished out of the rotation. A flag costs one column in the Export and the Restore. A timestamp would add a value that nothing reads, and the migration would have to invent one for each Item already at 100, which it sets to read to the end instead.
- **An Item that fits on one screen reports 100 when the Reader opens it.** It has nothing to scroll, so no scroll would ever send a percent, and the Today page would offer it again and again. The Reader checks once, after the fonts are ready, that the slot is shown and has no room to scroll and that the Item is not Link-only, and then sends the same write a scroll to the end sends. The mark follows the screen that measured it: an Item that fits in a wide window and scrolls in a narrow one is read to the end once the wide window opens it, and a later scroll back to the top in the narrow window clears the line but not the mark. Layout that grows after the check, such as an image that loads late, is not measured again.
- **`items.generation` counts the versions of an Item's content, and the step "Item text replaced" runs in every write that raises it.** Those are a refresh that stores other content than the Item holds and the Daily check's withdrawal of an X Item, of one of its quoted posts or follow-ups, or of a Kept reply. The step clears the percent and the mark, which measured the old text, and queues the Item's note for the Vault mirror. The revision check refuses a percent from a Reader that measured the old text. A refresh that finds the same content raises nothing: it stores the fetch result, writes the refreshed scores, posted dates and reported count into the stored thread copy, and keeps the percent, the mark and the Digest. A Reader that loaded the Item before that refresh therefore still saves a Highlight and a Reading progress with the revision it holds. A generation that rose on every refresh would make both saves answer 409 until the Reader read the Item again. The content is the same when the stored text, thread and repository description equal the new ones (a fetch compares the readable parts it already compares for an unchanged Digest, and a caller-sent Paste compares its text and thread the same way, so a text kept in a file is read for the comparison too). The write compares before its batch, and the batch commits only while `items.generation` still holds the value the comparison read. When it does not, the comparison runs again. The first content an Item stores always raises the generation from 0, because 0 means that no version is stored. The thread is compared with the newest stored capture, which is the one the post text came with, and the Digest reuse compares the capture the Digest covers, so the two stay apart when a Paste stored a newer capture without a new Digest. The description of a repository is compared because the Reader shows it when the README is missing; the stars, language, license, topics and last push are not, because they change without changing what the owner read. The note is queued either way. The withdrawal path queues the Item's note only through this step and reuses the deletion path's writes for the Topic pages, the Log months, the Index and the linking Items, so the note is queued once. The Digest of the replaced text publishes later, so nothing else changes at replacement.
- **The sender carries a measured 100 and the server repairs one that an earlier release left unmarked.** The sender replaces a pending measurement of an Item with the newest one, so a later measurement or the page-hide write could replace a pending 100 before it reached the server. The Reader also notes a completion on the scroll event that reaches the bottom, before the save delay replaces the pending measurement. So a scroll back within the delay still sends the completion with the lower position. A scroll-derived 100 is reserved for the actual end, within 1 CSS px (fractional scroll positions), so a position 99.5% down saves 99 and notes nothing. The note is made only for a scroll the owner drove, by input or by an explicit jump such as a click in Contents. An input or jump counts only once the slot's scroll position has changed with the same scroll height and viewport height. So a key, a wheel, a click or a Contents jump that moves nothing, as at a bottom that a resize clamped, notes nothing. A scroll event that arrives with a changed scroll height or viewport height, such as the clamp after a window resize, is not a scroll the owner drove. A save at the bottom after such an event stores 99 until the owner scrolls again. A completion that the owner drove to the end and then lost to a layout change in flight is therefore stored on the owner's next scroll, not at once. The sender adds `readToEnd: true` to a request that replaces a completing one for the same database and revision. The write sets the mark when the request has it, when the percent is 100, or when the stored percent is already 100. A repeated 100 is stored even though the percent is unchanged while the mark is missing, and a lower percent keeps a stored 100 as completion. The Today page also skips an Item whose stored percent is 100, because during a deploy an earlier release can write a 100 without the mark after the migration set it.

## Resurfacing

Each choice below weighed its cost.

- **The pick is a column of `items`, `resurfaced_on`: the start of the UTC day on which the Item was picked, in milliseconds.** A pick has to survive a reload, a second browser and a retry, and the next days read it back as "shown yesterday". A table of picks would hold the same two facts plus a join, a registry entry and an Export file. The column keeps only an Item's latest pick, so "shown longest ago" is exact and the history is not kept.
- **One statement records the pick, and it holds only while no Item with fetched content holds the day.** SQLite runs a statement as one unit on node:sqlite and on D1, so two first reads of a day cannot record two picks. The read that loses finds the winner's row and shows it. No lock and no retry loop are needed. The statement picks only an Item last shown before its own day, so a request that started before 00:00 UTC and writes after it cannot move the new day's pick to the old day. When two Items hold the same day, which a Restore of an Export that changed during its run can write, the page shows the one with the higher id among those with fetched content.
- **If the pick is deleted or becomes Link-only, the next read picks again. Reading it to 100 keeps it for the day.** The page already showed the pick to the owner, so reading it must not pull it away. A deleted or Link-only Item leaves nothing to read. The Link-only Item keeps its last-shown day so a refresh cannot put it back in the rotation the next day. If its content returns the same day, both it and its replacement hold that day. The page shows the one with the higher id.
- **Eligibility is whether the Item is read to the end, and the Item must hold content.** Reading progress is where the owner stopped (see Reading progress above), so an Item read to the end and scrolled back to the top would be offered again if the page read it. `items.read_to_end` is the done signal instead. Only an Item with content can be read to the end, so a Link-only Item could never leave the rotation by being read. An Item whose text changed is unread again, because the step "Item text replaced" clears the mark (see Reading progress above), and it is eligible on a later day; a refresh that finds the same text keeps the mark. The page also skips an Item whose stored percent is 100 without the mark, which an earlier release can write during a rollout.
- **The pick is two subqueries joined by `coalesce`, not one `ORDER BY resurfaced_on, saved_at, id`.** The Items never shown come first by oldest saved, and then the Items shown longest ago. The single `ORDER BY` gives the same rule, but SQLite then sorts every older Item to find one.
- **`items_resurfaced_on` is a partial index on the picked Items.** It also includes picks replaced after withdrawal. It serves the lookup of the day's pick, the guard and the order of the shown Items. The never-shown query reads `items_saved_at_id` in order and stops at its first eligible row. A full index on `resurfaced_on` would hold every Item, and after an `ANALYZE` SQLite scans it, because nearly every value is NULL. A partial index keeps its plan after an `ANALYZE` too.
- **The MCP server has no tool for the page.** Its tools carry the `read` scope and `readOnlyHint`, and a read of the Today page writes the day's pick and answers only the owner's session, as `GET /api/today` documents. An agent reads the newest saved Items with `search`.
- **The day is read at each request, and a cursor of an earlier day is refused.** A Load more after 00:00 UTC carries a cursor from the day before. The API answers 409 with the code `day-changed`, and the page reads the first page again, so the heading, the count, the older Item and the list all show the new day.
- **A day with no eligible Item is stored, so the next reads of that day scan nothing.** Without it, every read of the page walks every older Item: 64 to 74 ms on 100,000 Items, and the plan reads each of those rows, which D1 counts as rows read. The day goes in `database_identity.no_older_on`, a column of a one-row table that a Restore already replaces: the Restore sets it to NULL, so a library restored into an Instance that stored a miss is tried again. The write is in the same batch as the pick and holds only while no Item with fetched content holds the day. A Paste, a refresh that fetches content for a Link-only Item and a Reading progress change below 100 percent do not clear it, so a day recorded as empty stays empty. A column of `items` or a table of its own would hold the same day with a join or a registry entry, and a bounded scan would still read the rows it bounds.
- **While a Restore holds the library, the first read of a day stores nothing.** The page then shows the saved list and a line that says none is picked while a restore runs, and the first read after the Restore picks. A pick that still has fetched content is shown as before, because a read of it writes nothing.

Measured on 2026-12-11 on the container target's SQLite (Node 26.13.1) with a script that the repository does not keep. It migrated a new database, inserted 100,000 Items (two thirds with text, one in seven at 100 percent, one in five at 30 percent), and called `readToday` for 6 successive UTC days, then 5 more times for the last day. The two rows for no eligible Item used 100,000 Items of which half had no content and half were at 100 percent, and the same calls.

| Variant | First read of a day | Repeat read of the day |
|---|---|---|
| Partial index | 3.7 to 11.4 ms | 0.6 to 0.9 ms |
| Partial index after `ANALYZE` | 3.3 to 5.7 ms | 0.5 to 0.6 ms |
| No index | 44.2 to 54.0 ms | 14.2 to 22.7 ms |
| No eligible Item, the miss not stored | 69.6 to 82.1 ms | 64.1 to 73.7 ms |
| No eligible Item, the miss stored for the day | 64.3 to 88.2 ms | 0.5 to 0.9 ms |

## Reading place at a close

Measured on 2026-11-27 on the container target, on an image built from commit `d6543208`, in Chromium 156.0.8078.4, with a Playwright script that the repository does not keep. The window was 390 px wide, so the Reader was the page Reader and the slot was as tall as the window. The script saved one synthetic Item of 90 blocks, scrolled the Reader slot by wheel to `scrollTop` 4000, closed the Reader and reopened the Item from the place saved at the close. The place saved while reading was block 25, fraction 0.898, and restored 4000 in every run. The pane Reader, the Sheet, Firefox and WebKit were not measured.

| Close | Slot height | Runs | Saved at the close | Restored from the close |
|---|---|---|---|---|
| Mouse press on the back control | 844 px | 2 | block 25, fraction 0.898, offset 0 | 4000 |
| Touch tap on the back control | 844 px | 2 | block 25, fraction 0.898, offset 0 | 4000 |
| Escape | 844 px | 2 | block 25, fraction 0.898, offset 0 | 4000 |
| `focus()` on the back control, then Enter | 844 px | 2 | block 24, fraction 0.016, offset 0 | 3578 |
| Shift+Tab from the Reader's title to the back control (5 presses), then Enter | 844 px | 1 | block 12, fraction 0, offset 11.4 | 1890 |
| Mouse press on the gear, Escape to close Look settings, then a mouse press on the back control | 844 px | 1 | block 24, fraction 0.016, offset 0 | 3578 |
| Playwright `click()` on the back control | 844 px | 4 | block 24, fraction 0.016, offset 0 | 3578 |
| Mouse press on the back control | 700 px | 1 | block 25, fraction 0.898, offset 0 | 4000 |
| `focus()` on the back control, then Enter | 700 px | 1 | block 24, fraction 0.347, offset 0 | 3650 |
| Playwright `click()` on the back control | 700 px | 2 | block 24, fraction 0.347, offset 0 | 3650 |
| `focus()` then Enter, with the slot's `scroll-padding-top` set to 0 | 844 px | 1 | block 25, fraction 0.898, offset 0 | 4000 |
| Playwright `click()`, with the slot's `scroll-padding-top` set to 0 | 844 px | 1 | block 25, fraction 0.898, offset 0 | 4000 |

Each focus that reached a control of the Reader bar moved the slot up by half its height: 422 px at 844 px and 350 px at 700 px. In the Shift+Tab run every press moved the slot again, from 4000 down to 1890. In the 844 px runs with a Playwright `click()`, the slot's `scrollTop` was already 3578 at the click's `pointerdown`, because a Playwright pointer action sends the DevTools Protocol command `DOM.scrollIntoViewIfNeeded` for its target before its first press ([`_retryPointerAction`, Playwright v1.64.1](https://github.com/microsoft/playwright/blob/v1.64.1/packages/playwright-core/src/server/dom.ts)).

The table was measured without a scroll margin on the bar's controls. With `scroll-margin-block-end: var(--vh)` on each bar control, a focus on one moves nothing. Measured on 2026-12-02 in Chromium 156 on a local Node Instance at 390 × 844 px, with the slot's `scrollTop` set to 1336: `focus()` on the back control, the return of focus to the Look button after Escape, and 5 presses of Shift+Tab from the Reader's title each left `scrollTop` at 1336. Without the margin the same steps moved it to 914, and the Shift+Tab presses on to 0. In both builds Tab from the bar to the first link of the text still scrolled the link clear of the bar. On 2026-12-03 Chromium 156 repeated the focus checks on the page Reader at 390 × 844 px and on the List's Reader pane and the Sheet at 1440 × 900 px, from 900 px: every case left the slot at 900 px. With the Sheet's bar controls left out of the margin, focus on Close moved the slot to 475 px.

Closing the Sheet's dialog during layout-effect cleanup hid the slot before the Reader measured it. The final save read a `scrollTop` of 0 and cleared the stored place in all three Sheet cases, both with and without the bar's scroll margin. Removing the open Sheet lets the Reader save first. The browser then removes the dialog from the top layer as part of the [HTML dialog removal steps](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element).

## A navigation that never commits

Measured on 2026-11-28 in Playwright's Chromium 156.0.8078.4, on two loopback servers, with Playwright scripts that the repository does not keep. The page called `location.assign` to the other server and listened for `beforeunload`, `pagehide` and `visibilitychange` on `window` and for `navigate`, `navigateerror` and `navigatesuccess` on `window.navigation`.

| How the navigation ended | Events the page saw | Page after 2 s |
|---|---|---|
| Playwright `route.abort("aborted")` (`net::ERR_ABORTED`) | `navigate`, `beforeunload` | the same document |
| An answer with status 204 | `navigate`, `beforeunload` | the same document |
| CDP `Page.stopLoading`, which stands in for the Stop button | `navigate`, `beforeunload`, `navigateerror` | the same document |

A second script started a navigation to a server that answers after 4 s and called `window.stop()` 0.5 s later. A `fetch` to the page's own origin sent right after the stop answered 200 in 13 ms. 6 s after the start the page was still the same document and had seen no `pagehide`. Without `window.stop()`, the same navigation committed.

## GitHub token expiry in the prefilled link

The link to GitHub's new fine-grained token page sets `expires_in=365`. GitHub's documentation lists 1 to 366 days for that parameter ([pre-filling fine-grained token details](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)). On 2026-11-28 the form refused 366 on the owner's account with "The requested expiration (366 days) exceeds the allowed limit of 365 days". An organization can set a lower limit, so the GitHub token guide tells the owner to choose a shorter expiry when the form reports one.

## Shared appearance

Layout and Text size stay with each browser, because screen width and reading distance differ between a phone and a desktop.

The owner chose to keep the library's wait for the Instance's shared Look settings before showing Items (`useInstanceLook`). In the local measurements below, the Look and list answers finished within 1 ms of each other in 158 of 160 loads.

### Timing of the Look read beside the list read

Measured on 2026-12-13 at `ddc3ce31`, with a script that the repository does not keep, on the Node target and on the local Worker. The script starts the target, saves the Items and drives Chromium. It ran once for each target, in the devenv shell after `devenv tasks run web:build`:

```sh
node measure-look-read.ts <node|worker> <port> 40 <worktree> <output folder>
```

Each target started as the browser smoke starts it: the Node target with `NODE_ENV=production`, and `worker-local`, which runs `wrangler dev --local`, so workerd and a local D1 ran on the same machine. These numbers therefore hold no Cloudflare network time ([Open items and unverified claims](open-items-and-unverified-claims.md#access-http-and-screens)). The library held 60 Items, each saved by a Paste with page text and a Digest, so the first list page held 50 rows. The Instance had no stored Look settings, so the Look read (`GET /api/settings/look`) answered `{}`, and the browser held no pending Look changes. The browser was Chromium 156 at 1440 × 900 px. The host was a 16-thread Ryzen 7 7800X3D. The 1-minute load averages sampled at the start and end of each run ranged from 8.75 to 13.36.

Request round-trip time on loopback: one client sent 100 rounds of the three requests below, one request at a time, after 10 rounds of warm-up. The client timed each request from the call to the end of the answer's body. Each cell is the median in ms, with the 10th and 90th percentiles in brackets.

| Request | Node | Local Worker |
|---|---|---|
| `GET /api/session` | 1.08 (0.92 to 1.29) | 4.25 (3.93 to 4.92) |
| `GET /api/settings/look` | 0.89 (0.76 to 1.07) | 4.09 (3.83 to 4.68) |
| `GET /api/items?sort=saved-newest`, the list's first page | 26.75 (23.61 to 34.79) | 23.45 (22.76 to 26.28) |

Page loads: Chromium loaded `/` 40 times, each in a new context with the session cookie and an empty HTTP cache, then 40 times in one context with a warm cache. Each series followed 3 loads of warm-up. Times are in ms from navigation start. A request's time is the end of its answer in Resource Timing, and the first row's time comes from a MutationObserver that saw the first Item row inserted into the DOM. The runs did not measure when the browser painted the row. Each cell is the median, with the 10th and 90th percentiles in brackets, except the last row, which is the largest value.

| Measure | Node, new context | Node, warm cache | Local Worker, new context | Local Worker, warm cache |
|---|---|---|---|---|
| Look answer | 121.7 (116.2 to 127.7) | 55.9 (51.4 to 73.8) | 127.1 (121.9 to 136.5) | 58.5 (54.9 to 63.9) |
| List answer | 121.9 (116.4 to 127.9) | 55.6 (51.6 to 73.1) | 127.0 (121.7 to 136.3) | 58.2 (54.8 to 63.7) |
| First Item row inserted into the DOM | 159.6 (152.3 to 167.4) | 79.3 (73.4 to 99.6) | 159.9 (154.4 to 171.8) | 80.4 (74.7 to 87.1) |
| Look answer after the list answer, largest | 0.1 | 0.9 | 5.3 | 2.4 |

The browser started both reads after the session answered, with the list read first in every load. Alone, a Look request's round trip took about 1 ms on Node and 4 ms on the local Worker. Beside the list read it took 23 to 53 ms. In 158 of the 160 loads the Look and list answers finished within 1 ms of each other. In the other two, the Look answer finished 2.4 and 5.3 ms after the list answer. The first row was inserted a median of 22 to 38 ms after the later answer. These runs did not measure how much earlier the first row would appear without the wait. They also hold no server-side timing, so they do not show why the two answers overlap. On Node, one possible explanation is that `node:sqlite` runs each statement synchronously ([SQLite](https://nodejs.org/api/sqlite.html)) on the thread that serves both requests.

## Contrast of the palette tokens

Measured on 2026-12-07 on the design system's palette tokens as of commit `47172673`, with a script that the repository does not keep. No check in the gate repeats it ([Testing](../testing.md#what-no-check-covers)).

Method:

- Each token comes from its Theme block, with the Accent's hue and the Style's neutral hue and chroma. Sepia's accent soft tint is mixed in OKLab, as its `color-mix` says.
- Each OKLCH value is converted to linear sRGB with the [OKLab matrices](https://bottosson.github.io/posts/oklab/), and each channel is clipped to the range 0 to 1.
- Each pair is compared by the [WCAG 2 contrast ratio](https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio).

The four grounds are the page, the surface, the sunk surface and the accent soft tint. Each cell is the lowest ratio of its pairs, cut to two decimals.

| Pair | Light and Dark, Moss, Library | Light and Dark, every Accent and Style | Sepia, every Accent and Style |
|---|---:|---:|---:|
| Ink on the four grounds | 10.84 | 10.81 | 11.48 |
| Muted ink on the four grounds | 5.61 | 5.59 | 5.93 |
| Accent ink on the four grounds | 5.37 | 4.90 | 5.05 |
| Control line against the four grounds | 3.27 | 3.22 | 3.40 |
| On-accent text on the accent fill | 5.48 | 5.05 | 5.72 |
| Accent fill against the page, the surface and the sunk surface | 4.86 | 4.46 | 4.68 |

These values lie outside sRGB and were clipped: the accent fill and accent ink of Teal in Light and Sepia, the accent ink of Cobalt in Dark, and the accent soft tint of Cobalt and Rust in Light.

The figures cover token colours at rest. They say nothing about hover, press, forced colours, Tag hues, status tones, hairlines or a rendered component. The Font changes no colour.

## UI notes tool

The owner writes notes on a running copy of the app with Agentation 3.1.2, copies them with the toolbar's **Copy** button and pastes them into any agent ([development environment](development-environment.md#ui-notes)). The notes reach an agent by Copy and paste because that works for every agent on every machine and needs no note server, no MCP entry and no port forward. Agentation also ships a note server for agents, `agentation-mcp`. It keeps notes across restarts only with a native SQLite build (`better-sqlite3`, whose install script every CI install would have to run), it needs a port on the machine that runs the launcher and an MCP entry for each agent, and an agent on another machine could not reach it. Agentation was the only toolbar tried that has a channel to agents. The other tool tried was React Grab.

The package is a development dependency, and the toolbar runs only on the Vite dev server, never in a built app. Three facts were measured on 2026-12-11 with a fixture that the repository does not keep (a Vite 8.4.1 and React 19.3.1 app):

- **The app's Content-Security-Policy blocks the toolbar.** A served production build of the fixture under the policy that `DOCUMENT_HEADERS` sets, in Chromium, blocked Agentation's styles, so the toolbar drew unstyled across the page. The policy blocked React Grab's styles and its call to `react-grab.com` too.
- **The dev server matches the built app.** The fixture's dev server and its production build gave the same pixels on 7 screens: ImageMagick `compare -metric AE` printed 0 for each pair.
- **Size.** `gzip -9 -c <file> | wc -c` gave 98,775 bytes for the Agentation chunk, and 95,910 bytes for React Grab over two chunks.

Three more come from the installed package and from the launcher's dev server, checked on 2026-12-12:

- **The licence keeps the package out of every shipped artifact.** Agentation is under PolyForm Shield 1.0.0, whose condition 1 forbids use in a product or service that competes with the software (`LICENSE`, line 9 in the package). That condition would likely conflict with the AGPL-3.0-only of a public artifact. The web build, the container image and the Worker therefore hold no part of it, and `pnpm run build` followed by `grep -rliE 'agentation|data-feedback-toolbar|ui-notes' dist/web` exits 1.
- **`copyToClipboard={false}` shows success and copies nothing.** Agentation 3.1.2 computes `copiedOk = !copyToClipboard || await copyTextToClipboard(output)` in `dist/index.mjs`, so with the prop set to `false` the Copy button shows its check and writes nothing. The toolbar therefore keeps the default, `true`.
- **The toolbar gets a key for each route.** The app changes route with `pushState`, which fires no `popstate`, and the toolbar listens for a route change only through `popstate` and `hashchange`. With `useHashLocation` alone, after a `history.pushState` to another route the toolbar still showed the first route's marker and its enabled Copy button (1 marker before and after, observed 2026-12-12 in Chromium on the launcher's dev server). With a `key` from the Navigation API's `currententrychange` event, the toolbar starts again on the new route and shows 0 markers.

## pnpm optional peers

`projectScopedOptionalPeers: true` in `pnpm-workspace.yaml` makes each workspace project count only its own dependencies when pnpm resolves an optional peer ([peer dependency settings](https://pnpm.io/settings/peer-dependencies)). The `extension` package supplies the `eslint` and `jiti` peers that the root importer's dev tools (`@cloudflare/oxlint-config`, `vite`, `@vitejs/plugin-react`) would otherwise resolve to. With the line removed, `pnpm install --lockfile-only` under pnpm 12.24.0 rewrote 38 lockfile lines, all in dev tools, measured 2026-12-12. The production install is the same with or without the line.

## pnpm overrides for css-what

`cheerio-select@2.1.0` and `css-select@5.2.2` come from `addons-linter` (through `web-ext`) and request `css-what` `^6.1.0`, a range that stops below the fix for GHSA-9j36-46c5-8qff, GHSA-2xp8-p559-r942 and GHSA-4x64-245j-54h4 (fixed in 8.1.0). The two overrides in `pnpm-workspace.yaml` move only those two parents to 8.1.0, and `css-select@7.0.0` (through `linkedom`) takes 8.1.0 from the lockfile without one. A scratch Cheerio install with the same two overrides on Node 26.13.1 ran four selector queries with the expected results, and `pnpm run package:extension` passed `web-ext lint` with 0 errors on 2026-12-12. The selectors name exact parent versions, so they stop matching when either parent changes version. Then run `pnpm why css-what -r` and remove an override when no old range is left.
