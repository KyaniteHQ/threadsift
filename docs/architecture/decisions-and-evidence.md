# Decisions and evidence

This page holds the reasons behind product decisions and the measured or sourced facts that the code does not record. A fact here carries the command, address or source that shows it. [Open items and unverified claims](open-items-and-unverified-claims.md) holds a fact no run has proven.

## Product decisions

- **Name.** Threadsift was picked from 26 checked names for free `.app` and `.dev` domains and no app or real repository of the same name.
- **Licence.** AGPL-3.0-only, so a rival hosted copy must publish its changes. A licence check reads `pnpm licenses list --dev` as well as `--prod`, because the web assets ship the font files of the Fontsource packages, which are development dependencies. No package lists the fonts in `design/system/fonts`; their licence is the file beside them, and the build adds it to `font-licenses.txt`.
- **pnpm on Node, not Bun.** Vite, oxlint, Playwright and wrangler run on Node anyway, so Bun would be a third runtime to test.
- **Build or adopt.** The app is its own. Karakeep, Linkwarden, Shiori and Raindrop were rejected as the base. Karakeep was the closest, but it crawls the links it is given and has no comment-thread model, so a saved thread would become flat text, and its open issues report blocked Reddit crawling ([#2885](https://github.com/karakeep-app/karakeep/issues/2885)) and ask for saving X threads ([#1468](https://github.com/karakeep-app/karakeep/issues/1468)). Its repository and docs were read on 2026-11-03.
- **A public address.** Grok Bot's MCP connections run on Cursor's servers, so the app needs a public HTTPS address. Only Grok Bot stated this. No xAI doc and no run confirms it.
- **Obsidian.** The Vault mirror is one-way, as Readwise's Obsidian sync is: the owner reads in Obsidian and edits Highlights and Notes in Threadsift.
- **One codebase.** EdgeEver and Open Managed Agents already ship one app on both targets.
- **Export start during a Restore.** The start is refused, not queued until the Restore ends. A paused Restore holds the library until the owner resumes or cancels it, and Cancel empties the restored tables, so a queued Export would zip an empty library. The owner already holds the zip being restored.
- **Token budget default.** The Daily budget of a new agent token (`DEFAULT_TOKEN_BUDGET`) is the maintainer's choice, not a measured value.

## The look and the reading page

The owner made these choices.

- **Four Styles, each with its own layout.** They are a trial. The owner compares them on real pages, and in the end one stays. A Style that only changes faces and colours looks like the others from across the room, so each Style also places the Shelf, the list and the Reader in its own way. The markup is one, and [the CSS of the Style](web-app.md#one-markup-for-every-style) makes the difference.
- **Five Look settings.** Style, Theme, Text size, Text width and Card images. Font, Accent, Density, Hyphenation and Justification multiplied into looks that nobody had seen. Four Styles in Light, Dark and Sepia are 12 looks, and `pnpm run check:styles` measures the contrast of each one. No setting changes the faces or the accent of a Style.
- **Reading is a full page at every width.** One way to read needs one address, one Back and one layout for each Style. A list beside the text or under it takes width and attention from the text.
- **Delete at once, with Undo.** A question before every delete asks also when the owner is sure. The 8 seconds of Undo pass in the tab, before the Instance hears of the delete. Each request carries a deadline that the database checks in the batch that deletes, so a copy that arrives late deletes nothing. [Delete and Undo](web-app.md#delete-and-undo) and [Deleting an Item](data-model-outline.md#deleting-an-item) hold the hazards.
- **No keyboard shortcuts.** The keys that a browser and a screen reader give to a control stay. A single letter as a command clashes with typing and with assistive software.
- **No time estimates.** Every reader has another speed. The Reading progress line shows how far the owner got.
- **Each fact once.** The Kept strip is the only place that says how many comments the Digest kept. Lists and filters show no counts.

### Tailwind CSS and Base UI

Base UI supplies the behaviour of the Menu, the tooltips and the dialogs: focus, dismissal, placement and the ARIA roles. It brings no look, so the Styles draw it as they draw everything else. Tailwind CSS places the parts of a screen beside their markup and reads its values from the tokens.

Each file of the production build, compressed with `gzipSync` of Node 26 and added up, in kB (1,000 bytes), on 2026-12-24. The base is `40dc1833`, the last commit before the Styles of today. The first page is the entry script, the scripts it imports statically and the stylesheet that `index.html` links.

| | Base | Four Styles |
| --- | ---: | ---: |
| JavaScript, first page | 187.1 | 251.5 |
| JavaScript, whole app | 337.9 | 405.1 |
| CSS, first page | 21.0 | 31.6 |
| CSS, whole app | 22.1 | 37.8 |

- Builds that leave out one part at a time put Base UI at 51.3 kB of the first page. The Menu alone is 13.0 kB, the Tooltip 3.8 and the Dialog 2.4. The rest is code that any one of the three needs.
- Tailwind CSS adds 1.9 kB of CSS and no JavaScript.
- The Menu stays on the first page. Loading it on the first press would save 13.0 kB, and it would need a trigger of its own, a wait, the keyboard opening and a message for a failed load.

## Design review

Impeccable Reviews is a GitHub App in closed beta, and its hosted pull request reviews do not run without per-PR previews. A sign-in to the Impeccable reviews app on 2026-11-19 answered "Paused for maintenance". So Impeccable runs local-only in this repository, and no Impeccable session is renewed, because only a hosted review would use one. The project config's `"telemetry": false` leaves four account features on: the block Impeccable writes into each agent's user rule file, the Pro engine, the fetch of the account's design preferences, and the lines that send design rounds to Impeccable's hosted Loop and Studio. The Claude Code and Codex settings turn each of them off with its own variable. On a signed-in machine the engine still reads the account's plan about once a day, and no variable but `CI` stops that.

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

Comparable hosted services cost $3 to $13 a month (Karakeep $4, Linkwarden $3, Readwise Reader $7.99, mymind $7.99 to $12.99, from their pricing pages). Threadsift's price is not decided. The rules that bind the hosted product are in [the roadmap](../../roadmap.md#hosted-product).

## The Grok CLI X reader is removed

The container read X links with the Grok CLI until 2026-12-10. The reader drove grok 1.0.x only, and Grok Build 2.x (the unified channel, 2.0.15 on 2026-12-10) replaced that CLI. Three facts ruled out a port:

- On a signed-in Grok Build 2.0.15, grok's own X search tool (`x_search`) answered "X search is not available for this account." The account had no SuperGrok or X Premium+ plan.
- Grok Build 2.x refuses `--json-schema`: "outputSchema (--json-schema) does not apply to Cursor-managed inference".
- The only route that read X from grok 2.x was the X API through the account's X connector (`GetDynamicTools` and `CallDynamicTool`). A Grok Build 2.x TUI session of 2026-12-10, read from its transcript and its session database, called the connector's `get_posts_by_id` and `search_posts_all` through `CallDynamicTool` and then ran Shell (`jq`, and `curl` on the post's `t.co` links). That spends X API credit outside the Instance's X API limits and counter. The X API reader already has its own limits and counter.

The owner decided to remove the reader, with no port to 2.x, no fallback, no compatibility branch and no version detection.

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
- **How current a stored post must be.** X has answered this. Its [developer guidelines](https://docs.x.com/developer-guidelines) say "Remove content within 24 hours if deleted on X." X staff wrote "This needs to happen as soon as reasonably possible, or within 24 hours of a request from X or the account owner." and "The policy doesn’t set a specific check interval." ([Private market research notes from public Posts](https://devcommunity.x.com/t/private-market-research-notes-from-public-posts-app-use-case-guidance/278439/2), 2026-10-16). Of an app that checks once a day they wrote "Your compliance setup also looks solid: daily batch compliance, removal within 24 hours of a request, and no X content in analytics." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). The choice: Threadsift checks stored X posts once a day, and checks at once on a removal request. The daily check meets the 24 hours that start at a request from X or the account owner. For the 24 hours that start at the deletion on X, X's only published words are the guideline's line and the staff reply that called a daily check solid. The daily check alone does not bound the time from a deletion to its removal at 24 hours, because the batch job reports a delete only some time after X recorded it (Delete latency, below): a post deleted shortly before the job starts leaves the library with the next day's job, a day and the job's half hour later. Check now removes it when it runs.
- **How current a shown post must be.** X's [Developer Policy](https://docs.x.com/developer-terms/policy) says "If you don’t use X for Websites to display content, then you must use the X API to retrieve the most current version available for display." No published text says whether a daily check meets that line or whether each display needs a lookup first. The hosted product shows no stored X post, because its X Items are Link-only. A self-hosted Instance shows the stored post, and the daily check removes what X removed. That is a risk the owner of that Instance carries with their own X developer app.
- **Post text sent to a Provider for a Digest.** A Digest sends the post's text to the owner's Provider, a third party. Of the ban on training models, X staff wrote "Inference-only labelling with no training isn’t covered by that clause." They added "The Agreement doesn’t say outright that sending content to a model provider for processing is allowed, so if you want certainty, ask for written confirmation" ([Question: classificating and aggregating opinions about AI](https://devcommunity.x.com/t/question-classificating-and-aggregating-opinions-about-ai/278849/3), 2026-10-20). The [Developer Policy](https://docs.x.com/developer-terms/policy) says "You must notify us of any substantive modification to your use case and receive approval before you may begin using X Content for that new purpose." Two replies ask that the step be listed and confirmed. One says "They don’t name inference-only classification. The agreement does restrict giving X content to third parties, so please list this processing step in your use case and let the reviewers confirm it." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). The other says "If you later expand the scope, for example by sending Post text to a third-party model, keeping a raw-text archive, or using the data commercially, let us know and get approval before you make that change" ([Private market research notes from public Posts](https://devcommunity.x.com/t/private-market-research-notes-from-public-posts-app-use-case-guidance/278439/3), 2026-10-16). A newer reply answers a self-serve personal use: an app that sends posts of the accounts its owner follows to Claude or ChatGPT for a summary, after that owner had updated the app's description. It says "As long as you follow our developer guidelines and Developer Policy, no written approval is necessary." ([X-Ai use case](https://devcommunity.x.com/t/x-ai-use-case/279356/5), 2026-11-20). That reply names only the training ban, the ban on inferring sensitive attributes or profiling users, the official API as the only way to read, and the automation rules for write actions. The choice: the use case of an X developer app that reads posts for Threadsift names the step that sends post text to the Provider, and an Item whose thread came through the X API goes to the Provider in every AI task. The owner decided this on 2026-12-05. The decision rests on the X staff reply of 2026-11-20 quoted above: a self-serve personal use whose app description names the step needs no written approval. The description of the owner's app has named the step since 2026-11-27. X has approved nothing for Threadsift. The Pay-Per-Use Agreement counts "derivative works" of a post as X Content, so the rule covers more than the Digest: a Related Items pick, a Topic page overview and the weekly Proposals send an Item's Digest, its Tags or its Summary to the Provider, and they take such an Item too.

  On 2026-11-27 the owner posted on X's developer forum and asked where a pay-per-use developer sends a use case. Two pages read on 2026-12-05 show where it stands. The owner's forum profile listed the post as pending and no thread existed for it, so it was not public. A notice of the same kind by another pay-per-use developer, posted on 2026-10-27, got the staff answer "We’re checking with the team on the guidance that applies here and will follow up in this thread" and no ruling before the thread closed on 2026-11-14 ([Flaghand: notice of updated use case](https://devcommunity.x.com/t/flaghand-app-33572566-pay-per-use-notice-of-updated-use-case/279374)). X's answer to the owner's post goes into this page when it comes. If X says no, Items read through the X API stop going to the Provider.
- **When pay-per-use needs Enterprise.** The [Pay-Per-Use Agreement](https://docs.x.com/developer-terms/ppu-agreement) says the plan is "designed for hobbyists, commercial prototyping, initial development, early-stage X product integrations, and supporting applications with a limited number of end-users." X staff wrote "there’s no published numeric threshold for “a limited number of end-users.”" ([Does a multi-tenant scheduling SaaS fall under the service bureau restriction?](https://devcommunity.x.com/t/does-a-multi-tenant-scheduling-saas-fall-under-the-service-bureau-restriction-and-what-counts-as-a-limited-number-of-end-users/273470/2), 2026-08-17) and "A solo, early-stage app fits that description. As it grows, X may review your usage and ask you to move to Enterprise." ([Clarification On Monetization And Use](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5), 2026-11-03). X names a route for a formal answer on each kind of question. For whether an app is a service bureau that needs Enterprise, "the Enterprise interest form is the correct starting point, including when you need a use-case / compliance review rather than an immediate purchase." ([Which channel can provide a formal determination on the service bureau clause?](https://devcommunity.x.com/t/which-channel-can-provide-a-formal-determination-on-the-service-bureau-clause/273665/2), 2026-08-19).
- **A public demo of other authors' posts.** X's [Display Requirements](https://docs.x.com/developer-terms/display-requirements) bar the use of "X content to promote any product or service (e.g., by displaying X content in advertising or otherwise displaying X content to imply endorsement of any product or service) without explicit permission from the user." X has not said whether a public demo that shows the posts of authors who gave permission fits pay-per-use. The choice: the public demo shows only the owner's own X posts.

## The daily check of stored X posts

Three ways to ask X which stored posts it deleted, hid or changed were weighed, and the daily check and Check now use two of them.

| Way | What it costs | What it reports | How fast | Verdict |
|---|---|---|---|---|
| Batch compliance job (`POST /2/compliance/jobs`, type `tweets`) | No change of the balance for 10 ids (probe S7) | `delete` (deleted, protected, deactivated, suspended; an author's own delete carries the reason `deleted`), `rehydrate` (edited) and `scrub_geo` | 1,942 s for 10 recent ids (probe S7); 2,204 s and 2,324 s in the delete-latency jobs | The daily check |
| Plain lookup (`GET /2/tweets?ids=`, 100 ids a request) | 0.005 USD for each post X still shows; an error answer costs nothing (probe S3) | A removed post as an error entry; an edit only by comparing text | Within the request | Check now |
| X Activity API `post.delete` | Not billed per event ([event pricing](https://docs.x.com/x-api/activity/event-pricing)) | Deleted posts only | Pushed when it happens | Rejected |

- **Probe S7.** One job of 10 ids (2026-12-05). The total balance read 84.33 USD before the job, at the opening and closing reads of a rerun, and 60 s after the download, so the measured fall is 0.000000 USD. The balance moves in 0.01 USD steps and a billing lag is not excluded, so the price is below 0.001 USD an id and not known more closely. X completed the job 1,942 s after it was created. A separate script polled the job every 60 s after the probe's own run ended: 28 polls answered `in_progress` and the 29th answered `complete`. The download held 2 results of 10 ids, a suspended and a protected author, both as `delete` with the reason. A create while a `tweets` job is active answered 409.
- **Delete latency of the batch job (2026-12-06).** The real runs of the built image (the Instance's own daily job, and two jobs made by hand, ids submitted in the order shown) measured how long after a delete on X the job reports it. Times are UTC. A job of the Instance (id 2129423925721337856), created 03:53:21, 1 min after the owner deleted post A on X at 03:52:18, returned no line (result of 0 bytes). A job by hand (2129433736919797760), created 04:32:20 for 6 ids, returned a `delete` line for the 5 posts deleted 40 to 46 min before it (03:46:08, 03:46:08, 03:48:37, 03:49:41 and 03:52:17, by X's `deleted_at`) and none for post B, deleted 04:30:31, 2 min before it. A job of the Instance (2129454973595316224), created 05:56:43 for post C, deleted at 05:10:40, 46 min before, returned nothing (0 bytes). A job by hand (2129462160019353600), created 06:25:17 for posts B and C, returned both, 115 and 75 min after their deletes. Every line was `{"action":"delete","reason":"deleted"}`, the reason of an author's own delete, with `created_at`, `redacted_at` and `deleted_at`. The jobs took 2,204 s and 2,324 s. So X's record of a delete took between about 40 and 75 min to reach the job in these runs, and it is not a fixed delay: 46 min was enough in one job and not in another. Four jobs and 7 deleted posts are too few for an upper bound. The daily check therefore reports what X has recorded when the job starts, and a deletion made shortly before it arrives with the next day's check. Check now, the plain lookup, saw each deletion at once.
- **The daily check uses the batch job because it costs the least seen and reports edits.** S7 saw no cost, but the balance resolution and a possible billing lag leave 0.001 USD an id as the only bound that was measured, and a job of a whole library was never sent. So the Instance does not count the job at 0: it reserves that bound for each id before a job starts, and counts the measured fall of the balance after it. The half hour the job takes does not matter for a check that runs once a day, and X's own guidance quoted above calls a daily batch check solid. The lag of X's delete record does matter for how soon a deletion arrives (Delete latency, above), which is why Check now exists.
- **Check now uses the plain lookup because the batch job cannot remove a post at once.** It took 1,942 s to 2,324 s in the three jobs measured and it reports a delete only after X has recorded it, 40 to 75 min in the delete-latency jobs. The lookup answers in the same request. It bills 0.005 USD for each post X still shows, so a library of 1,000 stored posts costs up to 5 USD and about 205 USD for 41,000 (guess: a library of 1,000 Items with 40 replies each, before the once-a-day deduplication that X's pricing page calls a soft guarantee). That cost is why Check now spends the Daily check limit. It asks for up to 100 ids at a time and stops when the rest of the limit does not cover one more post.
- **The Activity API covers part of the job and needs more to run.** [Its subscription limit](https://docs.x.com/x-api/activity/introduction#subscription-limits) is 1,500 for a self-serve account, and a subscription filters by one user, so a library of more authors than that cannot follow every post. `post.delete` reports deleted posts only: the compliance table also lists a post that became protected, an account that was deactivated or suspended, and an edit ([Batch compliance, Post events](https://docs.x.com/x-api/compliance/batch-compliance/introduction#post-events)). It needs a webhook that is reachable from X or an open stream, which a self-hosted Instance behind a home router does not have.
- **One job at a time.** X allows one active `tweets` job for each developer app ([Job lifecycle](https://docs.x.com/x-api/compliance/batch-compliance/integrate#job-lifecycle)), and two Instances of one owner can share an app and a token. So the Instance adopts an active job only when it carries this Instance's own job name. An Instance that adopted another Instance's job would apply that result to its own library, miss its own posts and mark the day done. A database file copied to a second host copies the name too, so such a copy needs row 1 of `x_checks` deleted. X ends a job `failed` after 36 hours, and its guide says to split the ids by the time range of the posts after such a timeout.
- **One application of the check at a time: a lease claimed in one batch, and a condition on the writes of its holder.** Cloudflare's Cron Triggers page ([Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)) does not promise that two invocations never overlap, and `claimingRun` alone only spaces the starts of two ticks by 30 seconds. Check now also runs from the HTTP route, outside the ticks. So the scheduled tick and Check now take one lease before they apply anything.
  - **The claim.** One `batch()` deletes the expired lease rows, inserts the claimant's own row only when no lease row is left and the library has an identity, and reads that identity, so Restore cannot replace the library between the claim and the read. D1 runs a batch in order in one transaction and rolls it back whole when a statement fails ([D1 Worker API, `batch()`](https://developers.cloudflare.com/d1/worker-api/d1-database/)). The installed Drizzle D1 adapter's `SQLiteD1Session.batch` hands the statements to `D1Database.batch()` ([Drizzle's batch page](https://orm.drizzle.team/docs/batch-api) shows PostgreSQL and says nothing about D1), and the Node target runs a batch in one SQLite transaction. Two claimants therefore cannot both end with a lease row, whatever the order of their calls. Only one lease row is stored at a time. A row whose window has ended stays stored, and its holder stays valid, until a later claim deletes it. So a crashed holder's row blocks nothing after its window, but only a claim removes it. A claim made as two calls could: a claimant that had deleted the expired rows and not yet inserted let an older one insert, and its own insert then ignored that row at the edge of the window.
  - **The window.** It is 16 minutes because a Cron Trigger invocation has a wall time of 15 minutes ([Workers limits, wall time by invocation type](https://developers.cloudflare.com/workers/platform/limits/#wall-time-limits-by-invocation-type)). That bound covers Cron Triggers only. An HTTP request has its own rule, and the Node target sets no bound, so a holder can outlive its window. The window is not the guarantee. The guarantee is a condition on the holder's writes: the lease row must still exist and the library identity must match. Restore can reuse an Item id and its revision. The identity distinguishes the restored Item from the one the holder read.
  - **The guarded transitions.** The withdrawal batches, `progressedRun`, `endedRun`, `recordedRun`, the claim of a scheduled run and `checkReserved` carry that condition in the statement or the batch that writes. Leased writes also require the library to be free of a Restore hold. Otherwise a tick could count an empty library as checked or delay recovery by another minute. A hold does not cancel the cost of a request already sent.
  - **The claim of Check now.** Check now claims its run before it takes the lease. Only the terminal run seen in its snapshot of post ids and cursor may be replaced. A delayed request cannot rewind a newer run’s cursor and pay for the same posts again. Without a usable token, Check now records failure in the claim itself. A separate end could arrive after a scheduled tick took over the same run and cut off paid work.
  - **A job created before eviction.** X may have billed a balance read or accepted a job before its holder loses the lease. A refused write cannot tell us what X received. Keep the full reservation in that case, even if it leaves too little room for a retry that day. A failed reservation record before the first request can safely release the money.
  - **A Daily check interrupted by Restore.** The owner wants the restored posts checked that day within the existing daily limit. An unfinished job belongs to the old library. Adopting it can mark posts checked that X never saw. Even a completed check of zero posts can block the restored library until tomorrow. So `resetCheckProgress` lets the next tick start from the full list under a fresh job name. The old reservation stays in the day's counter. If X still has the old job active, the usual conflict delay applies. Even a completed check covered a different library, so every replacement starts a fresh schedule. The old Check now request ends there. Only the owner can request a paid manual lookup of the new library. A job conflict retries after an hour, which can put the retry past midnight UTC.
  - **The clock.** The key names the holder because the claim time cannot: two holders can read the same clock value, and a clock that steps back repeats one. Expiry compares the claim time with the claimant's clock only to end a lease. A clock that steps forward can end a live lease early, and the condition then stops its holder.
  - **Check now during a Daily check.** A Daily check that waits for X's job holds no lease between its polls, so Check now can start then although Settings shows the Daily check as running.
- **An edited post counts as refreshed through `items.fetched_at`, so a tick that stops partway does not refresh a committed group again.** The check must know which Items its earlier ticks refreshed. A cursor over Item ids misses an Item that comes to match between two ticks. A newer job id is no proof, because a Paste can open and close a fetch that reads nothing. A run name in `jobs.address` reaches the fetcher plug-ins through short links. `settle` writes `fetched_at` only on an ok read, so an Item whose `fetched_at` is later than the moment the check downloaded X's result was read after the edit, by whoever read it. An open read counts as well, whether a `fetch` or an `x_verify` (the intake job kinds): a fetch handed to X verification closes before the verified publish advances `fetched_at`, and a tick in between would ask for the same read again. The guarded batch of a refresh group repeats the condition in its update and its insert, because a Paste can finish between the filter's read and the write, and the lease does not serialize Pastes. The edges are in [Open items and unverified claims](open-items-and-unverified-claims.md) ("Refreshes resume").
- **A withdrawal counts the rows its own batch changes, in that batch.** A Paste can replace a thread after the check decides to withdraw a passage. Even when the passage has no place and the whole Item must be cleared, the decision belongs to the revision the check read. Otherwise the check can delete a Highlight on the replacement. A cut, a full refresh for a missing place and a reply drop each get one fresh read on conflict. A second conflict leaves the run for a later tick so an active writer cannot keep the lease busy. A retry must fit the original Check now budget or, for scheduled work, both the first 45 seconds from entry to `runXCheck` and the lifetime of the Job. Continuing Check now and downloading the results share those 45 seconds. A slow download can leave time for the initial attempt only. Counting the plan instead, once at the end of a tick or after each chunk, was tried and failed three reviews: it left out what earlier ticks did, counted what an earlier tick or a competing writer had already done, and every guard added to repair that opened a new window between two writers of one Item.
- **The check has its own limit.** The owner decided on 2026-11-27 that the check's reads never count against the reading limit of the X API reader.
- **`x-post-absent` says that X does not show the post, and `HOLDS_CONTENT` says whether the Item kept content.** A fetch can store `x-post-absent` and keep the saved content, and the withdrawal stores it after it removed everything, so the note cannot tell the two apart. An empty title cannot tell them apart either, because a Link-only Item can have a title. One rule, `HOLDS_CONTENT`, decides it wherever the app asks. A title, an author or a captured page that no fetch has published does not count. The Digest has its own rule, because it asks what a Digest may read.
- **What a withdrawn post removes.** When X reports a post gone, the check takes the broad reading of the Pay-Per-Use Agreement's "derivative works" ([What a deletion on X reaches](#x-developer-terms)): X has not said whether a Digest must go, and keeping it would leave the post's content in the library. So everything the Item holds that is derived from the post goes with it (`derivedWrites`). Other AI tasks can hold copies of the Digest: a Topic overview, a weekly disagreement check and the Related pick of another Item were sent its title and Summary, and a task keeps them while it waits for the Grok Bot's answer. Those tasks name no Item or another one, so they outlive the Item's own tasks. The owner decided that these copies go too ([AI tasks and Providers](ai-tasks-and-providers.md#the-task-row)). A weekly disagreement check that the Grok Bot runs also stores a context for its answer. The owner decided on 2026-12-19 that this context holds only the Item ids and Digest ids that the answer is checked against, and that the batch also takes the title and Summary out of a context stored with them. A job can read a Digest before the withdrawal commits and insert its task after it, which sends the removed text and, on the Grok Bot, stores the copy again. The owner decided on 2026-12-19 that the insert of a Topic overview, a Related pick and a weekly disagreement check checks the Digests it read, on a model Provider and on the Grok Bot, as the Grok Bot's Topic overview already did, and that the job reads its inputs again when one changed. [Open items and unverified claims](open-items-and-unverified-claims.md#x-api-reader) lists the copies in `ai_tasks` that stay. A Highlight's passage is the owner's selection of X content, so it goes too, and this is the one removal of a Highlight that the owner did not make. The Note stays, because it is the owner's own.
- **A quoted post or a follow-up that X reports gone is cut out of the Item, with no read of X.** The cut takes the Item's title again from the text that stays, and it writes the context of each Highlight it keeps again from that text, so neither holds words of the gone post. A Highlight on the post text goes when its place overlaps a cut passage. A Highlight on the post text that was already no longer found goes too, with its search entry. It has no place to compare with the cut, and a refresh that read the gone post with other words is what leaves that post's words in such a Highlight. A Highlight does not record which post its words came from, so the owner decided on 2026-12-19 that every such Highlight of the Item goes, also one that holds the post's own words. The check does not compare the text before and after the cut, and it does not look for the words of a Highlight again, because posts in a row can hold the same words. When two follow-ups open with the same words and X reports the first gone, a comparison reads those words as unchanged, and the Highlight on the gone follow-up stays on the same words of the next one. A post has its place in the Markdown and a Highlight has its place in the text that the Reader shows, so the check reads each part of the Markdown on its own (`heldOutside`) and takes the places only when the parts, one after another, give the text that the Reader shows before and after the cut. The new Digest reads the latest stored thread, and a Highlight on a comment that this thread does not hold is marked as no longer found. The owner decided that a Kept reply that X reports gone takes the same path: the reply is dropped and a new Digest is queued, with no read. A fetch or an `x_verify` job of the Item that is open when the cut or the drop commits can hold the thread from before X's report and publish the gone post again, so the check closes that job and opens a new fetch in its place. An Item with no open read gets no fetch. A run on the Node target against a loopback stand-in for the X API showed what clearing the whole Item and fetching it again costs: an Item with one Highlight on its own words and one on a reply lost both when its quoted post was reported gone, a second fetch job opened, and the day's X API spend rose from 60,000 to 105,000 micro-USD. On 2026-12-19 the same run with the cut kept both Highlights, opened no job, sent no request and left the spend at 60,000. The place is stored and never looked up in the text for two reasons. An author can type a line shaped like the header of a quoted post, and an `excerpt` that looks for that shape stops at such a line. A line number that the joiner counts differs from the Markdown parser's where the post text holds U+2028 or U+2029, and a Reader that goes by it shows a quoted post without its byline. [Open items and unverified claims](open-items-and-unverified-claims.md) lists the rows and the texts for which the check clears the Item and fetches it again instead.
- **An Item keeps the ids of the X posts its Digest was made from until a new Digest replaces that Digest.** A read of X can stop returning a quoted post or a follow-up that an earlier read stored. The write of the new thread then drops the post's `x_posts` row. The Item keeps its Digest when no Provider is set or the new Digest fails, and that Digest was made from the post. Without the ids, the check would no longer ask X about the post, and the Summary and Key points would keep its words after X reported it gone. The owner decided on 2026-12-19 that the Item keeps those ids, and that when X reports one gone and the stored post text no longer holds it, the check removes the Digest as a withdrawal of derived text does (`derivedWrites`) and queues a new Digest made from the stored text, with no fetch and no read of X. The same batch removes the Highlights on the post text that were already no longer found, as a cut does. The ids are rows of `digest_x_posts`, and each row references the `digests` row with `ON DELETE CASCADE` ([Data model outline](data-model-outline.md)). Every write that replaces or removes a Digest, or deletes the Item, therefore ends the list, and no writer of a Digest has to know about it. Two other models were not chosen. A role or a generation on `x_posts` would make the `excerpt`, the Reader's byline and the cut leave those rows out, and the rows would still need a reference to the Digest to end with it. A list of the posts each Digest task was sent misses a Digest that a caller sent with a Paste, which has no task. The check acts only when X reports such a post gone, not when X reports it edited ([Open items and unverified claims](open-items-and-unverified-claims.md#x-api-reader)). On 2026-12-19 migration `0020_x_posts.sql` ran on `node:sqlite` and on local D1 (wrangler 4.173.1) over a database at `0019_item_revision_coverage.sql`: an Item with a Digest whose older thread named a quoted post and a follow-up got both rows, and an Item with no Digest and an Item with one thread got none.
- **An X author's picture is a `media` row with its own role and its own cap.** Pictures used to share the 20 places of an Item's images with its photos, and the row of a picture that failed took a place too. A run on the Node target against a loopback stand-in for the X API on 2026-12-19, before the change, stored 15 of the 20 photos of a post chain when its 5 authors had pictures (20 when they had none), and none of the 4 photos of a post whose 20 repliers had pictures. After the change the same runs stored 20 and 4 photos and 20 author pictures, and a picture that answered 404 kept a failed row and took no photo place (photos stored 19 before, 20 after). An author picture is not a photo of the post, so the cap is 20 on its own (`X_AUTHOR_PICTURES_MAX`), and the owner approved it. `x_authors` references the `media` row, and the Reader builds the route of the picture when it reads. A stored route as text would need a check of its own at a Restore, and could name a file no `media` row holds.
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

The open Reader compares `revision` between two reads of its list row ([Freshness](web-app.md#freshness)). The other fields of the row cannot stand in for it: a Highlight, a Note or a Related Items pick stored from another browser, a new title of a related Item and the delete of a related Item change none of them.

- **The database raises it, in triggers.** A writer of a per-Item table then cannot forget the revision.
- **It is a table of its own, `item_revisions`.** A column of `items` would rewrite, at each change, a row that can hold 1,000,000 bytes of post text.
- **A mark raises it, and Reading progress does not.** The triggers leave out `items.reading_progress`, `items.read_to_end` and `items.resurfaced_on`. The list row already carries the percent, and a Reader that read again for a percent would read again after each of its own saves. The write of a mark raises the revision itself, also when the mark changes nothing else ([Marks and measurements](#marks-and-measurements)).
- **A Paste that leaves the Item's rows alone raises it when the Item is what the Paste kept.** A short link stored for a known Item writes only `item_aliases`, and a second failed Paste of a short link whose job is still open writes nothing. A delete pressed before that Paste would otherwise remove the Item that the Paste just named ([Deleting an Item](data-model-outline.md#deleting-an-item)). So the batch of the Paste raises the revision itself, and it reads its answer after the raise. An alias that is already stored raises nothing. The alias table has no trigger for this, because a trigger needs a migration.
- **A save in the Reader answers with it.** The Reader then tells the list row of its own save from a change made elsewhere. Without it the Reader would read the detail again after each of its own saves, and a Highlight removed during a slow read would abort that read and start another. On the Node launcher (2026-12-19), a Reader that kept or removed a Highlight, in the post text and in a comment, or saved a Note sent no `GET /api/items/{id}` after the list read that followed. A Note stored from outside between a removal and its answer made the Reader send one.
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

`X_REPLIES_MIN` and `X_REPLIES_KEPT_MAX` are our choice. For the DeepSeek post (`https://x.com/deepseek_ai/status/2121247896918253875`, 465 replies reported) the 80% likes rule alone kept 6 replies, so the minimum brought in the next ones down to the 20th.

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

## Excerpt text window

The source window of 4,096 code points (`COVER_SOURCE_WINDOW`) and the cover limit of 640 visible code points (`COVER_CHARACTERS`) are estimates for a card of 16:10 that shows the text. No page shows it now. The server projects the Markdown before it sends the list, so HTTP and MCP callers receive visible text. On a local Node run, projecting 50 link-heavy windows took 173 to 190 ms after warm-up and reduced 204,850 source bytes to 32,000 text bytes before JSON encoding. Each window held copies of `[Room notes](https://example.com/manual) for the next rehearsal. ` repeated to fill it.

The window comes from the Item's own text: the list query reads the first 4,097 code points of `items.post_text` when the text is stored in the row, and the first post-text search part when it is stored in a file (a text over 1,000,000 bytes, `INLINE_TEXT_BYTES`). The search parts cannot stand in for the row, because the search cut can leave a short first part (a text of `「`, 170,000 `山` and `」` has a first part of one character, and so does any text whose first word crosses the 125,000-unit boundary after a short opening) and its stored body of a word over 125,000 units lacks the word's default-ignorable characters, so a Persian text with U+200C would lose it in the `excerpt`. Joining the first parts also reads far more: the index `search_parts_item` covers `item_id` alone, so a join of the first 20 post-text parts visits every search part of the Item. On 2026-12-16 a page of 51 Items with 2,000 comment parts each (SQLite 3.54.0, Python `set_progress_handler` counting every VM step) took 37,769 steps reading the first part, 549,861 joining the first 20 and 36,749 reading `items.post_text`.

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

A new app builds its Hono router matcher on its first request (`buildAllMatchers` in the RegExpRouter), so the cost is more than `createApp` alone. A queue message or a Cron run builds the ports only.

The same two commands with `--candidate` set to an entry that builds the ports for each request and builds the app once for the isolate give, against `183eceb7`, a wall-time difference of 0.00 (-0.21 to 1.19), 0.22 (-0.71 to 0.75) and -0.78 ms (-0.80 to -0.25) on the three API routes (3 runs), and a CPU difference of 0.20, -2.22 and 0.72 ms (1 run). The negative values show that the build of the ports is below what these runs resolve. A queue message or a Cron run therefore pays well under 1 ms. This is inferred from the HTTP routes, because the tools send no queue message and no Cron trigger.

## Worker startup

Cloudflare gives a Worker 1,000 ms to parse and run its global scope. Wrangler's default bundling puts dynamic imports in the entry, so deferring evaluation still leaves compilation at startup. The custom build gives the handlers and deferred libraries their own modules. The CPU and latency cost of the first load of each remains unmeasured. [Worker startup limit](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time) and [Wrangler bundling](https://developers.cloudflare.com/workers/wrangler/bundling/)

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

`pnpm run build:worker` runs in the gate's `check` job through `ci:build`. It imports the built bundle in local workerd and reads the CPU time of the import from `/proc`. With wrangler 4.169.0 and this `wrangler.jsonc`, wrangler starts two `workerd` processes and does not say which one runs the Worker, so the check adds up every `workerd` that is a direct child of the tool, and the figure includes the proxy's work for the request. The check needs Linux.

The probe paths are under `/api/`, which `assets.run_worker_first` sends to the Worker before the asset binding, and the tool checks the body of each answer. So an asset at the same path, or a path that stops being Worker-first, cannot pass for a measured import.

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

Startup waits for `buildFailed` beside `reloadComplete` and `error`. `events.once` alone rejects only on `error` ([events.once](https://nodejs.org/api/events.html#eventsonceemitter-name-options)), while wrangler emits `buildFailed` for a bundler error ([`handleErrorEvent`](https://github.com/cloudflare/workers-sdk/blob/wrangler@4.169.0/packages/wrangler/src/api/startDevWorker/DevEnv.ts) in wrangler 4.169.0). With only `reloadComplete` awaited, a valid entry that imports a missing file ended at the 30 s deadline without wrangler's message. With all three awaited, the same entry fails after 277 to 291 ms with `Could not resolve "./absent.mjs"`.

One run may take 30 s (`RUN_DEADLINE_MS`), three times the 10 s that `wrangler check startup` allows. A SIGKILL of the tool leaves the runtimes and the scratch folder behind. The handler's first invocation and its lazy imports fall outside this startup check.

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

On 2026-12-13 a scratch Playwright spec, kept outside the repository, measured one reload in Chromium on the Node target. The command was `THREADSIFT_TARGET=node pnpm exec playwright test -g "one refresh of a deep list"`, with a config that extends `playwright.config.ts` and runs that spec. The spec saved 220 Items, scrolled the List until 200 rows (4 pages of `PAGE_SIZE`) were loaded, dispatched a `visibilitychange` event to start a reload, and counted the browser's `GET /api/items` requests. That run made 4: the first page and 3 cursor pages. On the Instance, in the default order with no search, each request makes one D1 call: the first page's call is a batch of the page query and the filter counts, and each cursor page's call is one page query.

The owner keeps this reload because it picks up changes to the deeper loaded rows and fills the range through the loaded edge. Two cheaper reloads were weighed:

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

## Pictures on the Index

- **The Index looks for the picture of each Topic on its page in one statement, with no stored choice.** It walks the Items of those Topics by `items_topic` and looks for a stored picture of each, so it costs more for Topics with many Items. A stored choice would need an update at each new picture, delete, Restore and change of Topic.

Measured on 2026-12-24 with a script that the repository does not keep, on the container target's SQLite (Node 26.15.0) and on local D1: 5,000 Items with 2,000 characters of text, half of them with two pictures, in 100 Topics. The times are medians of 30 runs. The first statement of the Index, which reads the names and counts, is the one it had before the pictures.

| Items per Topic | SQL for the pictures, SQLite | `GET /api/topics`, SQLite | The same, local D1 | Rows read for names and pictures, D1 |
|---|---|---|---|---|
| 50 in each | 4.0 ms | 39 ms | 48 ms | 2,703 and 7,000 |
| 4,000 in the first | 6.0 ms | 40 ms | 50 ms | 4,663 and 12,000 |

Most of the time goes to the excerpt of the 50 Items on the page. With a text of one word the pictures take 7 to 9 ms in place of 38 ms. The first page of the Item list, which makes the same excerpts, took 39 ms.

## Reading progress

- **The measure is the slot's `scrollTop` over its scrollable room.** It needs no knowledge of the Item's parts, and the Reader already reads `scrollTop` for the place. It counts folded comments and the side column as length, so a long fold moves the number when it opens. A measure by text blocks would ignore folds but would need a block count that changes with every comment selection.
- **It is where the owner stopped, not the furthest point.** The place and the line then agree, and scrolling back to the top clears both. The furthest point would show a full line for an Item the owner left open at the top again.
- **It is a column of `items`.** The list already selects the row's columns, so the line costs no join, and the Export carries it. A table of its own would need a join in every list read and a registry entry for one number.
- **Only the percent is shared.** A second browser shows the line and opens the Item at the top. Restoring a second browser to the percent would be an estimate: the fonts, the folds and the lazily loaded comments change the height that the percent was measured on, and the tab's place already restores to the passage by its text.
- **The server keeps no write order.** Two requests of one Item that overtake each other on the network could leave the older value, and an order column would need a second column in the Export and the Restore. The sender keeps one write of an Item in flight instead. The write the Reader sends when it closes or the page hides is the exception: it leaves at once beside a write that is on its way, so the older value can be stored last. Once every write is answered, the tab reads the status of the Item once and shows what is stored. A write without an answer can still land later, and the next list read shows it.
- **Read is a second column, `items.read_to_end`, which a scroll sets and never clears.** The percent is where the owner stopped, so it falls back to a smaller number or to none when the owner scrolls up again, and the pick of the day's older Item has to skip an Item the owner finished. A flag costs one column in the Export and the Restore. A timestamp would add a value that nothing reads, and the migration would have to invent one for each Item already at 100, which it sets to Read instead.
- **An Item that fits on one screen reports 100 when the Reader opens it.** It has nothing to scroll, so no scroll would ever send a percent, and the Shelf would offer it again and again. The Reader checks once, after the fonts are ready, and only while the owner has not moved the page and the Item's revision is the one of the opening. Fonts that load late would otherwise complete an Item that the owner marked as unread meanwhile. The mark follows the screen that measured it: an Item that fits in a wide window and scrolls in a narrow one is Read once the wide window opens it, and a later scroll back to the top in the narrow window clears the line but not the mark. Layout that grows after the check, such as an image that loads late, is not measured again.
- **`items.generation` counts the versions of an Item's content, and the step "Item text replaced" runs in every write that raises it, except the first content of an Item.** Those are a refresh that stores other content than the Item holds and the Daily check's withdrawal of an X Item, of one of its quoted posts or follow-ups, or of a Kept reply. The step clears the percent and the mark, which belong to the old text, and queues the Item's note for the Vault mirror. An Item that held no content has no old text, so its first content keeps the percent and the mark. Without that exception, a mark on a Link-only Item would be lost to the fetch that follows it. When X no longer shows the whole post, nothing is left to read, so a Read Item stays Read and only the percent goes. The generation check refuses a percent from a Reader that measured the old text. A refresh that finds the same content raises nothing: it stores the fetch result, writes the refreshed scores, posted dates and reported count into the stored thread copy, and keeps the percent, the mark and the Digest. A Reader that loaded the Item before that refresh therefore still saves a Highlight and a Reading progress with the revision it holds. A generation that rose on every refresh would make both saves answer 409 until the Reader read the Item again. The content is the same when the stored text, thread and repository description equal the new ones (a fetch compares the readable parts it already compares for an unchanged Digest, and a caller-sent Paste compares its text and thread the same way, so a text kept in a file is read for the comparison too). The thread is compared with the newest stored capture, which is the one the post text came with, and the Digest reuse compares the capture the Digest covers, so the two stay apart when a Paste stored a newer capture without a new Digest. The description of a repository is compared because the Reader shows it when the README is missing; the stars, language, license, topics and last push are not, because they change without changing what the owner read.
- **The sender carries a measured 100 and the server repairs one that an earlier release left unmarked.** The sender replaces a pending measurement of an Item with the newest one, so a later measurement or the page-hide write could replace a pending 100 before it reached the server. The Reader also notes a completion on the scroll event that reaches the bottom, before the save delay replaces the pending measurement. So a scroll back within the delay still sends the completion with the lower position. The note belongs to one text and one Item revision, so a mark as unread ends it and the next scroll sends none. A scroll-derived 100 is reserved for the actual end, within 1 CSS px (fractional scroll positions), so a position 99.5% down saves 99 and notes nothing. The note is made only for a scroll the owner drove, by input or by an explicit jump such as a click in Contents. An input or jump counts only once the slot's scroll position has changed with the same scroll height and viewport height. So a key, a wheel, a click or a Contents jump that moves nothing, as at a bottom that a resize clamped, notes nothing. A scroll event that arrives with a changed scroll height or viewport height, such as the clamp after a window resize, is not a scroll the owner drove. A save at the bottom after such an event stores 99 until the owner scrolls again. A completion that the owner drove to the end and then lost to a layout change in flight is therefore stored on the owner's next scroll, not at once. The pick of the older Item also skips an Item whose stored percent is 100, because during a deploy an earlier release can write a 100 without the mark after the migration set it.

### Marks and measurements

- **A mark and a measurement carry the Item revision they were made on, and the Instance refuses any other.** A mark as unread clears the percent. Without the number, a percent that was measured before the mark and arrives after it would make the Item Started or Read again. Every mark therefore raises the revision in its own batch, also when it changes nothing else, so a mark also refuses the measurements made before it and an opposing mark made on the same revision. A mark that arrives late cannot undo one that its owner never saw.
- **A request without `itemRevision` answers 409, not 400.** A tab that an earlier release loaded sends none and knows only 409, after which it reads the list again. The Instance stores nothing for it, because it cannot tell whether the measurement is older than a mark.
- **The price is a lost measurement.** A finished Digest, a Highlight or a Note raises the revision too, so a percent that was on its way is refused. The next scroll measures again.
- **The Reader measures when the owner moves the page, and never at the moment it sends.** The 400 ms delay, a closing Reader and a hidden page only send a measurement that exists. One made at the sending would carry a revision that the owner's movement had never seen, and a percent from before a mark would then count after it.
- **Two marks can stop a pass of the Daily check.** The withdrawal of a part of an X Item checks the revision, reads again after a refusal and tries once more. A second mark in that moment ends the pass, and the Item and the work after it wait for the next step of the same run. The run counts each removal in the batch that makes it, so the next step counts nothing twice. If the download of the results expires before that step, the run fails and the next Daily check does the work.

### Views

- **One table maps each View to the reading states it shows** (`VIEW_STATES`). The Instance filters by it. A browser that decides whether a row still belongs to its View takes the rule from it too, so the two cannot disagree.
- **`view` defaults to `all` in the API, so an agent, the Threadsift bot and an MCP client that send none see the whole library.** `counts.total` stays the whole library in every View. The other counts follow the View.
- **A View has no index.** A page walks the Sort order's index and stops when it is full. The worst case is a library whose Items of the View are the last in the order. Measured on 2026-12-23 on the container target's SQLite (Node 26.15.0) with a script that the repository does not keep: 100,000 Items with a title and a short text, the median of 7 calls of `listItems`.

| Library | View | First page with counts | A page from the middle | Search with counts |
|---|---|---|---|---|
| 9 of 10 Items Read | To read | 37.3 ms | 6.0 ms | 276.2 ms |
| | Started | 24.2 ms | 6.1 ms | 282.4 ms |
| | All | 38.7 ms | 6.7 ms | 305.5 ms |
| All Items Read except the 10 oldest | To read | 43.1 ms | 16.8 ms | 284.5 ms |
| | Started | 40.3 ms | 15.9 ms | 277.8 ms |
| | All | 37.0 ms | 5.5 ms | 294.5 ms |
| No Item Read or Started | To read | 59.8 ms | 5.5 ms | 296.7 ms |
| | Started | 69.5 ms | 23.6 ms | 280.7 ms |
| | All | 37.7 ms | 5.3 ms | 298.1 ms |

## Resurfacing

- **The pick is a column of `items`, `resurfaced_on`: the start of the UTC day on which the Item was picked, in milliseconds.** A pick has to survive a reload, a second browser and a retry, and the next days read it back as "shown yesterday". A table of picks would hold the same two facts plus a join, a registry entry and an Export file. The column keeps only an Item's latest pick, so "shown longest ago" is exact and the history is not kept.
- **One statement records the pick, and it holds only while no Item with fetched content holds the day.** SQLite runs a statement as one unit on node:sqlite and on D1, so two first reads of a day cannot record two picks. The read that loses finds the winner's row and shows it. No lock and no retry loop are needed. It holds only while the day is not stored as empty, too. Without that, a slow first read stored a pick beside an empty day that a faster read had stored, and the next read denied the pick. The statement picks only an Item last shown before its own day, so a request that started before 00:00 UTC and writes after it cannot move the new day's pick to the old day. When two Items hold the same day, which a Restore of an Export that changed during its run can write, the Shelf shows the one with the higher id among those with fetched content.
- **If the pick is deleted or becomes Link-only, the next read picks again. Reading it to 100 keeps it for the day.** The Shelf already showed the pick to the owner, so reading it must not pull it away. A deleted or Link-only Item leaves nothing to read. The Link-only Item keeps its last-shown day so a refresh cannot put it back in the rotation the next day. If its content returns the same day, both it and its replacement hold that day. The Shelf shows the one with the higher id.
- **Eligibility is whether the Item is Read, and the Item must hold content.** Reading progress is where the owner stopped (see Reading progress above), so an Item read to 100 and scrolled back to the top would be offered again if the pick read it. `items.read_to_end` is the done signal instead. A measurement completes only an Item with content, so a Link-only Item would leave the rotation only by a mark.
- **The pick is two subqueries joined by `coalesce`, not one `ORDER BY resurfaced_on, saved_at, id`.** The Items never shown come first by oldest saved, and then the Items shown longest ago. The single `ORDER BY` gives the same rule, but SQLite then sorts every older Item to find one.
- **`items_resurfaced_on` is a partial index on the picked Items.** It also includes picks replaced after withdrawal. It serves the lookup of the day's pick, the guard and the order of the shown Items. The never-shown query reads `items_saved_at_id` in order and stops at its first eligible row. A full index on `resurfaced_on` would hold every Item, and after an `ANALYZE` SQLite scans it, because nearly every value is NULL. A partial index keeps its plan after an `ANALYZE` too.
- **Another gives the replaced Item the day before (`POST /api/shelf/older`).** That day already means "not again today" to the first pick, and a column for swaps would need a migration. The next swaps take the Items never shown, then those shown longest ago, then go round the Items that hold the day before in the order they were saved. The Item shown yesterday holds that same day, so an Item swapped out today can come back before it. The price is that an Item swapped out does not come back when its replacement is deleted, so the day can end with no older Item while one is eligible.
- **A swap names the Item it replaces and the day of the Shelf it was pressed on, and the batch that writes checks both again, by the clock of the database.** It checks the library too. A request that waits past 00:00 UTC, or past a Restore, would otherwise move the pick of a day or a library that its owner never saw. Two presses on one Item move one step, because the second no longer names the pick. Once the Items have gone round and the first one is back, a late repeat of its first press moves once more. A version of the pick would stop that, and it would need a migration.
- **A read of the Shelf that has to store the day's pick reads everything again in the batch that stores it.** Its first results can belong to the day or the library before. It starts again when the day has changed, at most 3 times. While a Restore holds the library it answers its first results and stores nothing.
- **The browser stores the Item last read there with a random mark for each action** (`remembered-item.ts`). An Item that fits on one screen counts as read only once the fonts have loaded, and another tab can open other Items meanwhile. The tab notes the stored action when it opens an Item and lets a late fit write only over that exact action. The id alone would not do: another tab can end at the same Item again. The tab remembers the Item at the scroll and not with the delayed Reading progress, because a timer that ends late in one tab would replace the later movement in another. It writes only when the stored value is not its own last one, because each write sends an event to every other tab. An opening adds a mark of its own to the stored action, so a tab that goes on scrolling writes once more and the late fit of that opening finds a newer action. When the browser refuses that mark, the opening writes no fit, because it could not see such an action.
- **The plain To read list leaves out the Items on the Shelf, so its first draw waits for the first read of the Shelf, for at most one second.** Without the wait the list would drop rows a moment after they appear. A read that takes longer draws the list without the Shelf.
- **A press on Another without an answer is never sent again.** The Instance may have stored it, and a repeat would move once more. The browser reads the Shelf instead and shows what is stored.
- **The MCP server has no tool for the Shelf.** Its tools carry the `read` scope and `readOnlyHint`, and a read of the Shelf writes the day's pick and answers only the owner's session, as `GET /api/shelf` documents. An agent reads the newest saved Items with `search`.
- **A day with no eligible Item is stored, so the next reads of that day scan nothing.** Without it, every read of the Shelf walks every older Item: 64 to 74 ms on 100,000 Items, and the plan reads each of those rows, which D1 counts as rows read. The day goes in `database_identity.no_older_on`, a column of a one-row table that a Restore already replaces: the Restore sets it to NULL, so a library restored into an Instance that stored a miss is tried again. A Paste, a refresh that fetches content for a Link-only Item and a Reading progress change below 100 percent do not clear it, so a day recorded as empty stays empty. A column of `items` or a table of its own would hold the same day with a join or a registry entry, and a bounded scan would still read the rows it bounds.

Measured on 2026-12-11 on the container target's SQLite (Node 26.13.1) with a script that the repository does not keep. It migrated a new database, inserted 100,000 Items (two thirds with text, one in seven at 100 percent, one in five at 30 percent), and read the day's pick for 6 successive UTC days, then 5 more times for the last day. The two rows for no eligible Item used 100,000 Items of which half had no content and half were at 100 percent, and the same calls.

| Variant | First read of a day | Repeat read of the day |
|---|---|---|
| Partial index | 3.7 to 11.4 ms | 0.6 to 0.9 ms |
| Partial index after `ANALYZE` | 3.3 to 5.7 ms | 0.5 to 0.6 ms |
| No index | 44.2 to 54.0 ms | 14.2 to 22.7 ms |
| No eligible Item, the miss not stored | 69.6 to 82.1 ms | 64.1 to 73.7 ms |
| No eligible Item, the miss stored for the day | 64.3 to 88.2 ms | 0.5 to 0.9 ms |

The Shelf looks for the newest Started Item in the order of `items_saved_at_id` and stops at the first one. With none in the library it walks every Item at each read, which D1 counts as rows read. An index on the reading state would need a migration. Measured on 2026-12-23 on the container target's SQLite (Node 26.15.0, load average 24 to 26 from other work) with a script that the repository does not keep: 100,000 Items with a short text, the last 1,440 of them saved that day, 7 calls of `readShelf` for each cell and 200 swaps one after another. The fourth column asks for the oldest Item, which is Started only in the second row.

| Library | First read of a day | Repeat read | Repeat read with a remembered Item | Swap |
|---|---|---|---|---|
| 1 of 10 Items Started | 5.8 to 14.9 ms | 0.9 to 7.0 ms | 0.9 to 7.7 ms | 4.6 to 21.1 ms |
| Only the oldest Item Started | 151.2 to 208.1 ms | 78.8 to 107.2 ms | 0.7 to 2.6 ms | 4.4 to 14.9 ms |
| No Item Started | 160.4 to 209.3 ms | 76.0 to 105.7 ms | 60.9 to 130.2 ms | 4.0 to 16.8 ms |
| All Items Read | 127.4 to 176.0 ms | 50.9 to 78.4 ms | 55.0 to 77.3 ms | no older Item |

## Reading place at a close

Measured on 2026-11-27 on the container target, on an image built from commit `d6543208`, in Chromium 156.0.8078.4, with a Playwright script that the repository does not keep. The window was 390 px wide, and the slot was as tall as the window. The script saved one synthetic Item of 90 blocks, scrolled the Reader slot by wheel to `scrollTop` 4000, closed the Reader and reopened the Item from the place saved at the close. The place saved while reading was block 25, fraction 0.898, and restored 4000 in every run. Firefox and WebKit were not measured.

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

The table was measured without a scroll margin on the bar's controls. With `scroll-margin-block-end: var(--vh)` on each bar control, a focus on one moves nothing. Measured on 2026-12-02 in Chromium 156 on a local Node Instance at 390 × 844 px, with the slot's `scrollTop` set to 1336: `focus()` on the back control, the return of focus to the Look button after Escape, and 5 presses of Shift+Tab from the Reader's title each left `scrollTop` at 1336. Without the margin the same steps moved it to 914, and the Shift+Tab presses on to 0. In both builds Tab from the bar to the first link of the text still scrolled the link clear of the bar. On 2026-12-03 Chromium 156 repeated the focus checks on the page Reader at 390 × 844 px, from 900 px: every case left the slot at 900 px.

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

Text size stays with each browser, because reading distance differs between a phone and a desktop.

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

## UI notes tool

The notes ([development environment](development-environment.md#ui-notes)) reach an agent by Copy and paste because that works for every agent on every machine and needs no note server, no MCP entry and no port forward. Agentation also ships a note server for agents, `agentation-mcp`. It keeps notes across restarts only with a native SQLite build (`better-sqlite3`, whose install script every CI install would have to run), it needs a port on the machine that runs the launcher and an MCP entry for each agent, and an agent on another machine could not reach it. Agentation was the only toolbar tried that has a channel to agents. The other tool tried was React Grab.

The package is a development dependency, and the toolbar runs only on the Vite dev server, never in a built app. Three facts were measured on 2026-12-11 with a fixture that the repository does not keep (a Vite 8.4.1 and React 19.3.1 app):

- **The app's Content-Security-Policy blocks the toolbar.** A served production build of the fixture under the policy that `DOCUMENT_HEADERS` sets, in Chromium, blocked Agentation's styles, so the toolbar drew unstyled across the page. The policy blocked React Grab's styles and its call to `react-grab.com` too.
- **The dev server matches the built app.** The fixture's dev server and its production build gave the same pixels on 7 screens: ImageMagick `compare -metric AE` printed 0 for each pair.
- **Size.** `gzip -9 -c <file> | wc -c` gave 98,775 bytes for the Agentation chunk, and 95,910 bytes for React Grab over two chunks.

Three more come from the installed package and from the launcher's dev server, checked on 2026-12-12:

- **The licence keeps the package out of every shipped artifact.** Agentation is under PolyForm Shield 1.0.0, whose condition 1 forbids use in a product or service that competes with the software (`LICENSE`, line 9 in the package). That condition would likely conflict with the AGPL-3.0-only of a public artifact. The web build, the container image and the Worker therefore hold no part of it, and `pnpm run build` followed by `grep -rliE 'agentation|data-feedback-toolbar|ui-notes' dist/web` exits 1.
- **`copyToClipboard={false}` shows success and copies nothing.** Agentation 3.1.2 computes `copiedOk = !copyToClipboard || await copyTextToClipboard(output)` in `dist/index.mjs`, so with the prop set to `false` the Copy button shows its check and writes nothing. The toolbar therefore keeps the default, `true`.
- **The toolbar gets a key for each route.** With `useHashLocation` alone, after a `history.pushState` to another route the toolbar still showed the first route's marker and its enabled Copy button (1 marker before and after, observed 2026-12-12 in Chromium on the launcher's dev server). With a `key` from the Navigation API's `currententrychange` event, the toolbar starts again on the new route and shows 0 markers.

## pnpm optional peers

`projectScopedOptionalPeers: true` in `pnpm-workspace.yaml` makes each workspace project count only its own dependencies when pnpm resolves an optional peer ([peer dependency settings](https://pnpm.io/settings/peer-dependencies)). The `extension` package supplies the `eslint` and `jiti` peers that the root importer's dev tools (`@cloudflare/oxlint-config`, `vite`, `@vitejs/plugin-react`) would otherwise resolve to. With the line removed, `pnpm install --lockfile-only` under pnpm 12.24.0 rewrote 38 lockfile lines, all in dev tools, measured 2026-12-12. The production install is the same with or without the line.

## pnpm overrides for css-what

`cheerio-select@2.1.0` and `css-select@5.2.2` come from `addons-linter` (through `web-ext`) and request `css-what` `^6.1.0`, a range that stops below the fix for GHSA-9j36-46c5-8qff, GHSA-2xp8-p559-r942 and GHSA-4x64-245j-54h4 (fixed in 8.1.0). The two overrides in `pnpm-workspace.yaml` move only those two parents to 8.1.0, and `css-select@7.0.0` (through `linkedom`) takes 8.1.0 from the lockfile without one. A scratch Cheerio install with the same two overrides on Node 26.13.1 ran four selector queries with the expected results, and `pnpm run package:extension` passed `web-ext lint` with 0 errors on 2026-12-12. The selectors name exact parent versions, so they stop matching when either parent changes version. Then run `pnpm why css-what -r` and remove an override when no old range is left.

## pnpm override for domutils

`linkedom@0.18.15`, which the app and `defuddle` use, requests `htmlparser2` `^10.1.0`, and `htmlparser2@10.1.0` requests `domutils` `^3.2.2`. That range stops below the fix for GHSA-42h4-gpjh-8xhf, GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762, GHSA-5pwf-qwq7-cwxj and GHSA-pvqx-4ghw-x6gp (fixed in `domutils` 4.1.0). The `htmlparser2@10.1.0>domutils` override moves only that parent to 4.1.2. linkedom uses the `Parser` of `htmlparser2` and none of its `domutils` exports, so pages parse as before.

Do not move linkedom to `htmlparser2` 11.0.0 to get the fix. It closes a comment at `<!--!>`, so an Item would save the hidden text after it. On 2026-12-22, `new Parser({ ontext: console.log }).end("<!--!> hidden -->")` printed ` hidden -->` with 11.0.0 and nothing with 10.1.0. The [HTML standard](https://html.spec.whatwg.org/multipage/parsing.html#comment-start-state) keeps that comment open.

`cheerio@1.2.0` still requests `domutils` `^3.2.2` through `addons-linter`, a dev dependency that `pnpm audit --prod` leaves out. The selector names the exact `htmlparser2` version, so it stops matching when that version changes. Then run `pnpm why -r domutils` and remove the override when no production path has an old version.
