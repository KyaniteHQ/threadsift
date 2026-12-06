# Fetchers

A fetcher turns a pasted link into the content of an Item. `readJob` picks one by the link's route (`linkRouteOf`). X has three readers of its own: the Grok Bot, the grok CLI and the X API. A number on this page with no source named is our choice, not a measurement.

Contents: [Article](#article), [GitHub](#github), [Reddit](#reddit), [X](#x), [Other](#other), [One hop](#one-hop), [Plug-ins](#plug-ins), [URLs and short links](#urls-and-short-links), [Private addresses](#private-addresses).

```text
fetch job
  |
  +-- the job holds an Extension page ........ publish that page
  +-- X link ................................. xRouteOf: Grok Bot, grok CLI, X API, or Link-only
  +-- a plug-in matches (container only) ..... publish the plug-in's page
  +-- Reddit post or comment ................. oEmbed, plus account fetch or archive fill
  +-- GitHub repository ...................... GitHub REST API
  +-- any other link ......................... guarded page fetch, then Article or Other
```

## Article

A plain `fetch` through `guardedFetch`, then Defuddle on the linkedom document, with Markdown output (`readArticle`). The title is the page's `<title>`, or Defuddle's title when the page has none. Pages that need JavaScript or a login come in through the Extension, because the Instance renders no pages. Defuddle's CPU cost is why the Cloudflare install needs Workers Paid ([Cloudflare deploy button](cloudflare-deploy-button.md)).

- A page of at least 100 words (`MIN_ARTICLE_WORDS`) is an Article. A shorter page is an Other Item. A video host (`VIDEO_HOSTS`) never becomes an Article. The check uses the final URL, because a page such as the Vimeo terms has thousands of words.
- Defuddle makes no requests. `readArticle` passes `useAsync: false` and a `fetch` option that refuses every request, because some extractors fetch extra pages with the global `fetch`, outside the guard. The guarded fetch cannot be passed instead, because the reader runs where no `Network` port exists (a worker thread on the container).
- The output is Markdown only. Defuddle keeps `video`, `audio` and `iframe` as raw HTML, and the Reader renders none, so `readArticle` replaces them with links before Defuddle runs ([Media](data-model-outline.md)).
- Both targets check element depth and image count before extracting an article. A page over either limit ends `unreadable` ([Decisions and evidence](decisions-and-evidence.md#parse-time-of-a-page)). Because Defuddle blocks its caller, the container keeps up to `CAPACITY.jobs` threads, each reading one page at a time. A thread that replies stays ready for the next page, including when it reports an unreadable page. A deadline during a read or a worker error ends that thread. A deadline reached while waiting for a thread cancels only the waiting read. Stopping the reader ends all its threads. The Worker reads inline under its CPU limit.
- `maxHtmlBytes` is the largest HTML page an adapter reads: 5 MiB on the container, 900 KiB on the Worker. A page over the cap is cut and never read as an Article, so it becomes an Other Item. The Worker cap lies between the largest page that stayed under the isolate's 128 MB and the smallest that passed it ([Decisions and evidence](decisions-and-evidence.md), Worker HTML cap).
- The `alias` in `wrangler.jsonc` points `turndown` and `@mixmark-io/domino` at their Node builds. Without it, wrangler follows turndown's `browser` field to a build that needs a global `document`, which workerd lacks, and every conversion returns the raw HTML. Wrangler resolves an alias from the project root, so both packages are direct dependencies at the versions `defuddle` resolves, and a `defuddle` update moves them with it.

## GitHub

The GitHub REST API on both targets, anonymous or with the owner's optional token ([Add a GitHub token](../guides/github-token.md)). `fetchedOfRepository` runs for a link of kind `github-repo`, in place of the page fetch. A deep link such as an issue URL has the same kind and reads the same repository.

- The fetch makes one request for the repository and one for its README, with API version `2022-11-28`. The README request uses the owner and name from the repository answer, so a renamed repository reads the README of its new name, while the Item keeps the name it was pasted with ([Item identity](data-model-outline.md)).
- `Authorization: Bearer <token>` goes only on a hop whose origin is exactly `https://api.github.com`, so a redirect never carries it. A token the Instance cannot open ends the fetch as `github-token` without a request, and so does a 401 with a token sent. That fetch writes no content, so the Item keeps its earlier metadata and README, and the read never falls back to anonymous.
- The README request asks for the JSON form, because the raw media type returns no file name, and the fetch needs the name to tell Markdown from another format. The Item keeps the README as post text only when the name ends in `.md` or `.markdown` and the encoding is `base64`. The answer is cut at 768 KiB (`README_ANSWER_BYTES`), which holds a README of 512 KiB after base64 and JSON escaping. A cut answer is never parsed or stored: the read fails with `unreadable`, and a refresh keeps the earlier text and metadata. Relative links and images stay unresolved, because the Reader refuses a relative URL. A license of `NOASSERTION` is stored as no license.
- A repository 200 with a README 404 gives a ready Item with metadata and no text. A repository answer that is not 2xx (404, 451, or a 403 or 429 that is no rate limit), a README answer that is neither 200 nor 404, and a repository marked `private` all end the fetch with `status` and write no metadata. The Item then settles `ready` and Link-only with no failure reason and no Try again, and the owner pastes the link again. An answer that does not parse gives `unreadable`. A network error or a timeout takes the path it takes for a page.
- The guarded finishing batch writes the Item fields, the search parts, the `github_repos` upsert and the content generation together, so a runner whose claim was taken over writes none of them. A failed fetch writes no repository row.

### Rate limits

A 403 or 429 is a primary limit when `x-ratelimit-remaining` is `0`, and a secondary limit when the JSON `message` names a "secondary rate limit" ([GitHub's rate limit docs](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). A 403 or 429 that is neither takes the ordinary failure path and stores no cooldown. The Vault mirror uses a wider rule ([Vault mirror](vault-mirror.md), Bounds, files and retry).

- The status and headers classify first, so a header-confirmed primary limit never waits on the body. Only an answer the headers do not confirm gets its message read, cut at 8 KiB.
- For a primary limit the later of `x-ratelimit-reset` and `Retry-After` wins, because the later time is the safe one; a secondary limit uses `Retry-After` alone. `retryAfterMs` is the one reader of `Retry-After` for GitHub, the Vault mirror and Reddit, and it follows [RFC 9110, section 10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3). A blank or malformed value is no wait.
- With no usable time, the wait is 60 s for the first limited attempt and 120 s after that. No limit ever gives an immediate retry.

### Cooldown and attempts

- A limited answer stores the Instance's cooldown in `github_cooldown`, one row that never moves earlier. It lasts one hour at most (`MAX_COOLDOWN_MS`), because every documented primary limit is per hour, and a stored time further ahead is cut and written back. Saving or removing the token deletes the row and makes every `fetch` job that waits with `github-rate-limit` due in the same batch, because the token has its own limit, and then queues those jobs. The removal batch holds only while a token is saved, so removing a token that is not saved, or that a concurrent removal deleted first, changes nothing. A `fetch` job that defers with `github-rate-limit` after the row was deleted is due at once.
- Every request checks the cooldown first, so a Paste of any GitHub link waits for it. A request sent with a credential that was replaced or removed meanwhile stores no cooldown and goes out again with the current credential.
- A limited attempt counts once, whichever request was limited. The first two defer the job. The third ends the Item `failed` with the reason `rate-limited`, keeps its saved content and drops a pending caller Digest like `gave-up`. Finding a cooldown counts no attempt.
- Verify token on an Instance with no sealing key answers the refusal `secret-missing` before it looks for a token. With a sealing key and no token saved it answers `not-configured`, and with a token the Instance cannot open, `secret-missing`.
- Verify token sends no request during a stored cooldown and answers the refusal `rate-limited`. GitHub may count `GET /rate_limit` against the secondary limit, and a Verify during a secondary backoff would add to the load that caused it.

## Reddit

The title, author and community come from oEmbed. The thread comes from the first source that works: the Extension's `.json` content, `content` sent with a Paste, the connected account (self-hosted builds only, when its session works), or the archive fill. The Extension's `page` is the fallback when its `.json` request failed. One `.json` parser (`parseRedditThread`) reads the Extension's content, a Paste's content and the account fetch, and the archive fill builds the same wire types for the same thread builder. Both validate one reply Listing at a time, so nesting adds no call stack frames and needs no depth cutoff. A `more` stub whose replies were not fetched becomes a Context stub.

### Archive fill

The fill runs inside the fetch job next to the oEmbed request, only when the archive setting is on and the Item holds no thread. It reads Arctic Shift's post and comment tree with two guarded requests, one at a time: the post (`/api/posts/ids?ids=<id>`) and the whole tree (`/api/comments/tree?link_id=t3_<id>&limit=9999`).

- On a 429 the request is sent once more after the seconds in `X-RateLimit-Reset`. The wait ends when the fetch deadline aborts, and the request is then not sent. A reset over 10 s or a second 429 leaves the Item Link-only without waiting.
- An answer over 8 MiB, a timeout, an outage, a post the archive lacks and an answer the parser refuses all leave the Item Link-only. None of them fails the Item or retries the job.
- The oEmbed title wins. The archive's title is used only when oEmbed failed.
- When the archive puts a reply at the top of the tree because its parent is missing, the fill keeps the parent id, and the Reader groups those replies under one Context stub. The Extension, supplied JSON and connected account require the parent id to match the tree.
- A comment marked `_meta.was_deleted_later` becomes the `[deleted]` placeholder before parsing, so the Comment filter drops it and its replies keep their place.

### Connected account

The account is the first source for a post or comment with no saved thread, before the archive fill and whether or not the fill is on ([Connect a Reddit account](../guides/reddit-account.md)).

- The turn check runs first, so a job that has to wait sends no request, not even oEmbed. The oEmbed request starts after the account step, so a job that waits after its first answer (a window too small for the hidden replies, or a 429) has sent that one request to Reddit and no oEmbed request. One fill runs at a time, oldest job first ([Jobs, leases and the schedule](jobs-leases-and-the-schedule.md), The Reddit turn).
- The fill requests the post's `.json`, then the replies behind each `more` stub by permalink. Each address comes from `redditRefOf`, never from the pasted text. The Extension runs the same loop. Every request for a thread's `.json` sends `limit=500`. Reddit's API documentation gives no maximum for `limit`; the first answers of two long threads held 464 and 465 comments ([Decisions and evidence](decisions-and-evidence.md#reddit)). The fill follows the child ids Reddit returns while its request budget and deadline allow, and a stub left over stays a Context stub.
- The limits are 500 ms between request starts (kept on the account row, so it holds from one fill to the next), at most 100 requests, 8 MiB held, a stop at the first 429, and a server deadline of 90 s. The Extension's deadline is 150 s.
- Before each request the server asks whether the run still holds the turn, so Disconnect, `expired`, a closed or deleted job and a takeover stop the fill within one request.
- A fill that stops early stores the thread with Context stubs, so the requests already made are not thrown away. The stored thread has a null `archived_at`, because it is current.

### Transport

`redditSessionGet` sends one GET with the session to `www.reddit.com` through `originFetch`, the platform `fetch` with `redirect: "manual"`, the same on both targets. It fixes the host, follows no redirect with the session, sends the app's `Threadsift/1` User-Agent, refuses a path without a leading `/`, and cuts the body at `THREAD_CONTENT_BYTES`.

- A request that throws and an answer whose body cannot be read or passes `THREAD_CONTENT_BYTES` both count as status 0 in the `reddit-fill` line. Each also writes its own line first: `reddit-request-failed`, or `reddit-answer-unread` with the status of the answer, and the error class in both (`RangeError` for a body over `THREAD_CONTENT_BYTES`). No line holds the cookie, the path or the body.
- Reddit answered the Workers `fetch` with 200 for a valid session on 2026-11-25 ([Decisions and evidence](decisions-and-evidence.md), Reddit).
- A Cloudflare `530` error page throws, as on the Worker's `Network` adapter, so Verify answers `unreachable` and records no request window.

### Request limit and session health

- Reddit's `x-ratelimit-remaining` and `x-ratelimit-reset` (100 requests per about 600 s) are stored on the account row. No job takes the turn while the stored window is used up or `limited_until` is in the future. A used-up window whose answer has no usable `x-ratelimit-reset` (absent, not a number, or `0`) is stored as resetting after `WAIT_CHECK_MS` (5 minutes), the longest wait of a waiting job, unless a later reset is already stored. A stored window reset is cut to one hour, like `limited_until`.
- A 429 stores `window_remaining = 0` and `limited_until`: the largest of the answer's `x-ratelimit-reset`, its `Retry-After` and 60 s, cut to one hour. The job waits with `reddit-limit` and counts an attempt, and the third limited attempt uses the archive fill.
- A first answer that shows fewer requests left than the hidden replies need is dropped, and the job waits for the reset and counts no attempt, so a thread with fetchable stubs is not stored. A thread that needs 100 requests or more is stored with stubs.
- A 401 or 403 sends one `me.json` check with the same session. A 403 there is `blocked`, not `logged-out`, because Reddit answers 403 with the same network-security page to an altered session and to no session. A 401, or a 200 that names no account, is `logged-out` and sets the state `expired` at once.
- A fill whose first request and `me.json` check both answer 403 is one refused fill. `refused_threads` keeps the post id of each refused thread since the last answer that showed the session works, so a thread counts once however many retries it takes, and the third distinct thread sets `expired`.
- An answer that would change the session's state, and a fill's answer that would empty its refusals, apply only when the request started after the state's last change (`state_at`), so a late answer about an older state changes nothing. A Verify still in flight when the third refusal lands leaves the session `expired`, a late `logged-out` leaves a session that a newer Verify connected again `connected`, and a fill still in flight when the session expired leaves `refused_threads` as it is. A request that started in the same millisecond as the change counts as older. Verify then answers the stored state, not its own request's answer: `ok` while the session is `connected`, `logged-out` while it is `expired`, and `not-configured` when no account remains.
- The order is by `Date.now()` of the process that sent the request and of the process that wrote the change. On the Worker these can be two isolates, so a request from an isolate whose clock runs behind can count as older although it started later. Its answer then changes nothing, and a later Verify or Connect sets the state from a new request.
- An `ok` Verify answer on a `connected` session empties `refused_threads`, refusals counted while that Verify was in flight included, because the row keeps no time per refusal.
- Another status, a timeout, a network error or a parse refusal uses the archive fill for that fetch and leaves the state alone. How Reddit answers `me.json` for a logged-out session (401, a 200 that names no account, or 403) is unmeasured ([Open items and unverified claims](open-items-and-unverified-claims.md)).

### Supplied thread

`POST /api/items` with `content` is a Paste of a post or comment link with its `.json`. The server sends no request for thread JSON.

- `content` is one JSON text, or 1 to 101 texts: the thread's `.json`, then the permalink answers behind its `more` stubs. A comment link's tree starts at the response's outermost comment, whose parent may be outside the response ([Reddit's `context` parameter](https://www.reddit.com/dev/api/#GET_comments_{article})). Every other `parent_id` must match inside the response.
- The parser checks ids against the link and tree, and drops a deleted or removed body, `AutoModerator` and a bare agreement from the Kept comment candidates.
- The first text sets the Item's post, title and `reported` count. Each later text is a thread of the same post with exactly one comment at its top. That comment and its replies take the place of the `more` stub that lists its id. The stub stays, listing the ids not yet answered, until none is left. An answer that fills no stub answers 400 and changes nothing. A stub that stays is stored as a `more` row, which the Reader shows as a Context stub that says its replies were not saved.
- The thread rows go in as JSON arrays expanded with `json_each`, so no statement nears D1's 100-parameter or 2 MB limits. One batch writes the content and rows, increments the content generation, marks every open fetch job done so that an older fetch cannot overwrite the thread, and opens the Digest the caller sent.
- The caller's `keptComments` name each comment by its id at its Source, the `id` of a Reddit comment or of an X reply. An id written as Reddit's fullname, `t1_` and the id, is accepted too and stored without `t1_` (`SentCommentId`), because Reddit's own JSON names a comment that way and the Threadsift bot releases up to bot-v12 send that form. A model's answer is read the same way (`ModelCommentId`). Every comment id, and the parent id a Reddit or Arctic Shift reply names, is lower-cased where it enters (`CommentId` and the Reddit wire schema), as `parseLink` lower-cases a Reddit id in a link, so `T1_K3X9ZQ` and `k3x9zq` name one comment. Only an id of ASCII letters and digits is lower-cased: a model's id with any other character stays as sent and names no comment, so the Kelvin sign is never read as `k`.
- The caller's `keptComments` apply only in the batch that publishes that Digest, so a refresh keeps the last published selection readable until its Digest is accepted. A Digest from the Provider chooses its own Kept comments and keeps only ids it was shown.
- A Paste of the link alone refreshes the Item through oEmbed and keeps the stored thread.

### Supplied page

A Reddit post or comment link takes `page` as the Extension's fallback.

- When the Item already has a thread header (`threads`, so also a thread with no comments or no published Digest), the server refuses the page with 409 `page: the saved thread stays`, because a page holds fewer comments than the saved `.json` and would drop them at the next Digest. The check guards the batch that queues the page, so a `.json` save that lands meanwhile is never replaced.
- Otherwise the page takes the path of any sent page ([Publishing a sent page](extension-and-threadsift-bot.md#publishing-a-sent-page)). The Item keeps its Reddit Source and kind, gets the title, author and date of the page and the community from the link's `/r/<community>/` segment, and has no thread header and no comment rows.
- The 100-word minimum decides only whether the Item gets post text and images. Below it the Item keeps its title, author and community and stays a Reddit Item. A refresh by a page below the minimum clears the post text, the date and the stored images and advances the content generation (`empty-page`). The source and kind never change to Article.

## X

The owner chooses one reader in Settings. `routeOf` decides the route from the choice and the readers' states, and the fetch job follows that route and nothing else.

| Choice | Route |
|---|---|
| `auto` (also a missing choice) | The Grok Bot when its settings are saved and its key opens, otherwise the grok CLI when it is installed, otherwise the X API when a Bearer token is saved, otherwise Link-only |
| `grok-bot` | The Grok Bot only |
| `grok-cli` | The grok CLI only |
| `x-api` | The X API only |

- `autoReaderOf` holds the order of `auto`. `routeOf` and `GET /api/settings/x` both call it, so the `auto` field of the settings answer (the reader `auto` uses now and the reason: `bot-ready`, `cli-installed`, `api-token-saved` or `no-reader`) names the reader the next fetch takes.
- When the chosen reader cannot be used, the fetch ends a Link-only Item with a note that names the cause (`items.x_note`, `X_READ_NOTES`). No other reader is tried.
- `offeredReaders` leaves `grok-cli` out on the Worker and offers `x-api` on both targets. `chosenXReader` reads the saved row as it is, so an existing `grok-cli` row routes to no reader on the Worker and ends Link-only with `cli-not-installed`, even with an X API token saved. Settings, X posts, shows that saved choice as a segment, so it reads as what it is.
- On Cloudflare an X link goes to the Grok Bot when its webhook is ready, otherwise to the X API when a token is saved, otherwise it becomes a Link-only Item.
- Settings, X posts, offers the paid X API reader with its spend limits and the amount counted today. The route `PUT /api/settings/x` accepts it on both targets.
- Each reread follows the current choice, except that while the job has an open Grok Bot task (`hasOpenIntakeTask`), `xRouteOf` keeps the bot route. A failed bot answer is never retried through the CLI.
- A Paste with `content` ignores the choice, because it makes no fetch job.

### Grok Bot

`readJob` asks `xRouteOf` before any plug-in or built-in fetch. On the bot route the job runs `xIntakeKind`, so the send, the wait, the cap and the retries are the Grok Bot task lifecycle ([AI tasks and Providers](ai-tasks-and-providers.md), Grok Bot). No other source is tried after a failure. A bot that never answers ends the Item `failed` with `gave-up`. A bot that answers `unavailable` ends it Link-only with the note `bot-unavailable`.

### Grok CLI

`grokXFetcher` is `Ports.xFetcher` (`null` on the Worker, and on the container when no `grok` binary is on `PATH` at start). The CLI is an agent harness. The status id is the only outside input in its prompt. Posts reach the model only as tool results, so a run can return an incorrect answer, which is why the check against X exists.

- The CLI has its own 2 slots in `GrokAccess` (`CAPACITY.xFetches`, because xAI's quota is not Claude's or Codex's). A run waits up to 3 minutes for a slot and then runs up to 3 minutes. The fetch job's deadline on this route is the sum, and its claim adds the margin ([Jobs, leases and the schedule](jobs-leases-and-the-schedule.md), Deadlines, attempts and retries). Heavy posts took 90 to 110 s from the request, which is why the 120 s of other fetches is too short.
- The process starts with an environment built from nothing, so no key, proxy or `THREADSIFT_*` variable reaches it. The prompt asks the model for the post and a hostile post can override it, so the deadline and the 2 slots are the real bounds. The answer schema stays an object with a nullable `thread`, because the proven argument list (`PROVEN_ARGUMENTS`) is the one probed. The reader ranks the answer's replies and parses it with the parser a Paste uses, so the stored rows are the same.
- The run makes one `x_thread_fetch` for the post, which also returns its top replies nested under their parents (the one source of `parentId` for them), and one for each quoted post. Then it makes at most 6 `x_keyword_search` calls (`MAX_REPLY_CALLS`) with `mode: "Latest"` and `limit: 10`, the tool's largest limit: one for each band of likes (`min_faves:300`, `min_faves:100 -min_faves:300`, `min_faves:30 -min_faves:100`, `min_faves:10 -min_faves:30`, `-min_faves:10`), and one more with `max_id:<lowest id returned>` when a call returns 10 posts (`MAX_CALLS_PER_QUERY` is 2).
- The tool's `Top` mode is not ordered by likes, while `min_faves` filters exactly. On a post with tens of thousands of likes the first bands fill their pages with the band's latest replies, not its most liked. `max_id` is inclusive, so a band yields at most 19 distinct replies, and a repeated reply id in an answer keeps its first occurrence.

### The isolation rule

The run reaches the two X tools and the CLI backend's `web_search` and `open_page`. It reaches no local tool: no shell, file, edit, subagent, MCP or workflow tool.

- grok 1.0.77 cannot turn the backend tools off without losing `x_keyword_search`. `--disable-web-search`, `GROK_BACKEND_SEARCH=0` and `--disallowed-tools` with `web_search` each remove it, and `--tools x_thread_fetch,x_keyword_search` restricts nothing.
- The backend tools run on xAI's side and touch nothing on the host. A hostile reply can still make the model open a public page, which sends public post text and the Grok account's saved rules to a page of the attacker's choice. The stored answer still passes the shape checks (`XThreadSchema`, handle and size limits, `post.id` equal to the asked id) and the check against X, so a hostile run cannot store a post that X does not show under that id and author. A dedicated Grok account is the owner's mitigation ([Providers](../guides/providers.md)).
- The CLI's own record of a run holds the tool calls and the model's answer, never the tool results, so it cannot serve for the check.
- Probe: with the local tools of `DENIED_TOOLS` in `--disallowed-tools`, the run's `tool_definitions.json` is `[]` and the model still calls both X tools. A hostile prompt that asked for a file write, a file read and a page fetch could do none of the local things and fetched a public page through `web_search` and `open_page`. The hostile text sat in the prompt, not in a post, so no run showed a post steering the model.

#### The check at run time

The proven surface is the argument list and the local tool names a run exposes, which are none. No code compares the version string. `tool_definitions.json` under the run's `GROK_HOME` (not a documented interface) lists local tools only, so a change of the backend tools on xAI's side goes undetected.

- Before the first real fetch after start, and whenever the binary's path, size or modification time changes, `trialOf` makes two runs with the fetch's arguments and prompts that hold no outside text. The test run asks for an empty answer. The probe run (`probePrompt`) asks for a file write in the run folder and in its home, a read of a marker file that holds a random value, and a `touch` through the shell.
- Any entry at an asked path, or the marker's value in the probe's record (its output and tool list), bars the binary (`probe-acted`), however the probe ended, so a probe that wrote a file and then timed out is barred too. A tool in either run's list bars it (`extra-tools`). The binary is proven only when both runs list no tool, both exit with code 0, nothing appeared and the marker stayed out of the record. An unreadable list, a probe that did not exit cleanly, or an asked path the app cannot inspect proves nothing, and the next fetch tries again. Each trial logs `grok-trial` with its verdict.
- Every real run, a failed one too, is checked after it ends. A list with any tool refuses the fetch and bars the binary (`extra-tools`). A list that cannot be read discards the answer and proves again on the next fetch. A later result never replaces a bar (`keptBar`), because a run that started before a bar can end after it.
- A bar lasts until the process restarts or the binary changes ([Providers](../guides/providers.md) says how the owner clears one). The binary can still be replaced between the trial and the process start, and only the check after the run covers that window.
- A fetch refused by a bar logs `x-fetch-refused` with the category `surface-unproven`, the Item gets the note `cli-not-proven`, and Settings shows `not-proven` with the version. A fetch that the app could not confirm, because the run's tool list was missing, the binary changed between the trial and the run, or the trial was inconclusive, logs `surface-unconfirmed`, and the Item gets the note `cli-unconfirmed`.
- `GrokAccess` owns the proof and the 2 slots (`CAPACITY.xFetches`). Every fetch, every trial and every update command runs in a slot, so the app runs at most 2 of those grok processes at once. The short `--version` and `models` reads of the sign-in state run outside the slots.
- Run on 2026-11-27 with grok 1.0.92 through the app's own run code: the test run listed no tool and exited 0, and a hand-written probe prompt that asked for a file write, a read of a marker file and a shell command left no file and no marker text in the run record. In the container the same day, the trial proved 1.0.92 and 1.0.88. Stand-in binaries that never call xAI gave the other verdicts through the same code: a probe that exits 1 is inconclusive, and a probe that writes an asked file, prints the marker, or writes the file and then hangs past the deadline is `probe-acted`.

What the trial does not show:

- Anything about a prompt with outside text. A fetch puts X post text in front of the model, and the trial prompts hold none, so a CLI that acts only on a hostile post passes the trial. The check of each real run's tool list after it ends is the bound for that case.
- Anything about a binary that recognises the trial. The probe prompt is fixed text, and the binary runs as the app's user with the path of the real sign-in file before it is proven.
- Why nothing happened. A model that declines the probe's steps passes the file and marker checks as a CLI without the tools does; only the tool list tells the two apart.
- The backend tools `web_search` and `open_page`, which the isolation rule allows and the trial does not ask for.
- A read that the model does not repeat. The marker check sees the run's output and tool names, and the CLI records a tool call's input and never its result ([Open items and unverified claims](open-items-and-unverified-claims.md#grok-cli-as-the-x-fetcher)).
- Whether a downloaded release can be trusted. That trust comes from the CLI's own `grok update` and TLS, as for the installed binary, not from the trial.

#### The update

The container image enables daily Grok CLI update checks. When an update is available, the app relies on the CLI’s updater and TLS for its origin and runs the downloaded release as the app’s user with access to the data volume. Set `THREADSIFT_GROK_AUTO_UPDATE=false` to turn off these checks. Outside the image the variable defaults to `false`, so a Node target started on a developer's machine, such as `pnpm dev`, never replaces that machine's grok and spends no Grok runs on a trial. With `false` the app never starts the update command. A fetch run cannot update the CLI: it sets `GROK_DISABLE_AUTOUPDATER=1` and passes `--no-auto-update`, which the CLI's own headless guide names. grok 1.0.92 still accepts `--no-auto-update`, though its `--help` no longer lists it. The two update commands get neither, because they are explicit updates.

- Once right after start and then every hour, the app checks whether no fetch and no trial runs and whether a day has passed since the last check (`checkedAt` in `grok-update.json` in the data folder). A due check claims the day with an exclusive create of `grok-update.lock` in the data folder, reads `checkedAt` again, and records its time before it starts anything, so a crash or a failed check waits a day, and of two processes on one volume only one checks.
  - A lock older than 35 minutes, 5 minutes past the 30-minute limit of an attempt, counts as left by a crash.
  - A process breaks a stale lock with a hard link to it, named with the lock's inode and modification time. Only one process can make that hard link. It fails for every other process that read the same stale lock, so they back off.
  - The inode and the modification time together name the lock. The file system can give a removed lock's inode to a new lock, and the new lock has a newer time. So the process that made the hard link checks both on it, and backs off when they differ from what it read.
  - The winner then removes the lock, creates its own with an exclusive create, and removes the hard link.
  - On a volume where `link` fails with `EPERM`, `EOPNOTSUPP`, `EXDEV` or `ENOSYS`, a process renames the stale lock to a unique name instead, because only one rename of a file succeeds. It logs `grok-update-lock-without-hard-links` once per process. This path is weaker. A process that read the stale lock and then waited while another process broke it renames the new lock away. It sees another inode or time and renames the lock back. A process that creates a lock between those two renames runs an update beside the holder.
  - Each claim first removes the hard links and renamed locks (`grok-update.lock.` and a suffix) whose change time is more than 35 minutes old. A crash during a break leaves such a file. A break that cannot remove its own file logs `grok-update-link-not-removed`, and a later claim removes the file.
  - A crash delays the update at most until the first check that runs 35 minutes or more after the crash. With a check at start and every hour, that is less than 1 hour 35 minutes after the crash, once a process runs again.
  - The lock holds while each step of a break and each attempt end within 35 minutes. A process frozen longer than that at one step can remove the lock of the process after it.
- A `checkedAt` in the future logs `grok-update-clock` and counts as due. A state file that cannot be read or parsed logs `grok-update-state-unreadable`, is renamed to `grok-update.json.bad`, and the check runs once; the process also remembers its own last attempt, so a state file it cannot write does not make it check every hour. The state file is written to a temporary file, flushed with `fsync`, then renamed over the old one.
- It runs `grok update --check --json` and, when `updateAvailable` is true, `grok update --version <latestVersion>`, both with the empty environment of a fetch. The version must look like a version (`CliVersionSchema`) before it reaches the command line. `grok update` writes the new binary under `$GROK_HOME/downloads` and links it from `$GROK_HOME/bin/grok` (grok 1.0.88 updating to 1.0.92, 2026-11-27), so the app points `GROK_HOME` at a staging folder of its own, a new `.threadsift-update-<random>` folder beside the file the installed `grok` resolves to. The binary in use stays where it is, and X links are read with it the whole time.
- The update commands and the staged binary's trial each run in a slot. The app records the staged file's size, modification time, inode and SHA-256 before the trial. When the trial passes, it waits until it holds both slots, so no fetch is between its check of the binary and its run, reads the staged file again, checks that the installed `grok` still resolves to the same file, and only then `rename`s the staged file over it, which is atomic on one file system. A changed file logs `changed-during-trial` and installs nothing. The proof carries over to the installed binary when its inode and size match.
- When the trial fails, `grok-update.json` records the version and the verdict, Settings names them, and that version is not tried again; the next newer one is. An inconclusive trial, a failed download or a failed check changes nothing and waits a day. The attempt's staging folder is removed after it, and a staging folder older than 35 minutes is removed by the next attempt.
- The only write to the file in use is that `rename`, so a crash at any step leaves the old binary or the proved one, never a half-written file. The rename keeps the file's name, so after an update a file named for one version, such as `grok-1.0.88-linux-x86_64`, may hold a newer one; no code reads the name.
- A binary in a folder the app cannot write, such as a Nix store path, is not updated (`not-writable`), and the app downloads nothing. The check waits 60 s, and the download 10 minutes, a guess: the update from 1.0.88 to 1.0.92, with its trial, took 24 s in the container on 2026-11-27.
- Each attempt logs `grok-update` with its outcome and the version the check named.

### X API

`fetchedByXApi` reads the post through X's own API with the owner's Bearer token, on both targets. `xRouteOf` opens the sealed token once per fetch job and passes it in the route. Each request goes with `originFetch` to `THREADSIFT_X_API_ORIGIN`, so the reader needs no port of its own. The default is `https://api.x.com`. Another value must be an https origin, or http on a loopback host.

The answer is X's own data, so this route skips the check against X. `apiPublished` publishes the thread at once, with the same fewer-replies refusal and `holdsAtLeastStored` precondition as the other readers. The read shares the fetch job's deadline of 120 s (`FETCH_DEADLINE_MS`), and each request waits at most 15 s (`REQUEST_DEADLINE_MS`).

The planner (`nextRequest`) picks one request at a time from what the read holds so far:

1. The post: `GET /2/tweets/:id` with its author, its referenced posts and their authors. An answer that lacks the author's user ends the read with `api-answer-unreadable`, so the same lookup is never sent twice.
2. The Quote chain: one more lookup for each further quoted post, up to 5 quoted posts (`X_QUOTES_MAX`). The first lookup already holds the first quoted post. The read records the id of each post it looked up, so a lookup that returns no post is not sent again.
3. The replies, by full-archive search (`GET /2/tweets/search/all`) in pages of at most 100. Only a link to a conversation's first post reads replies. A link to a reply reads the reply and its Quote chain and no replies, because a search of the conversation returns the whole conversation, not the replies under the linked post. Every search sends `start_time`, the post's own time to the second, because without it the search covers only the last 30 days ([decisions and evidence](decisions-and-evidence.md#full-archive-search-window)):
   - A conversation of at most 100 replies: `conversation_id:<id>`, at most 2 pages, until 40 replies (`X_REPLIES_KEPT_MAX`).
   - A larger conversation: first the author's posts in it (`from:<author>`, the Author thread), then the other authors' replies with `min_likes:100`, `min_likes:10` and `min_likes:1` ([search operators](https://docs.x.com/x-api/posts/search/integrate/operators)), until 40 replies.
   - Searches go at least 1 s apart, because full-archive search allows 1 request per second ([rate limits](https://docs.x.com/x-api/fundamentals/rate-limits)).

`threadOf` maps the answers to the thread value the grok CLI produces, so the ranking, the cut, the join and the parser are the ones above and below ([Replies kept](#replies-kept)). A reply whose parent is missing stays, and the Reader groups it under a Context stub.

The post text is the `note_tweet` text when X sends one. Each `t.co` link is written out to its address, and `&amp;`, `&lt;` and `&gt;` are decoded, because X escapes them ([data dictionary](https://docs.x.com/x-api/fundamentals/data-dictionary)). Media links are dropped. A quote link is dropped only when the quoted post is in the shown Quote chain. A quote that X did not return, or one past the fifth, keeps its link in the text, so the Reader still shows what the post quoted.

#### Spend limits and the counter

X bills each post and each user an answer returns, 0.005 USD and 0.01 USD ([pricing](https://docs.x.com/x-api/getting-started/pricing)). It does not bill a resource again within the same UTC day, which its pricing page calls a soft guarantee, so the Instance counts every request. Media is counted at 0, because the balance showed no charge for a photo in probe S1. The balance moves in 0.01 USD steps, so a smaller charge would not show ([X API probe](ci-releases-and-rollback.md#x-api-probe)).

- `x_api_settings` holds the sealed token and two limits in micro-USD: for each Item on each UTC day (default 1 USD) and for each UTC day (default 3 USD). Both defaults are our guesses. The Item limit is at least 0.10 USD, so it holds one post lookup at its worst case. The day limit is at least 0.30 USD, so it holds one usage or balance read and one Item limit at its minimum.
- The worst case of a post lookup is 4 posts and 4 users, 0.06 USD (`X_API_LOOKUP_WORST`): the post, and one referenced post for each of X's 3 reference types (replied to, quoted, reposted), each with its author ([`referenced_tweets`](https://docs.x.com/x-api/fundamentals/data-dictionary)). The reader and the probe use the same bound.
- Every request to X goes through `meteredGet`. Before it is sent, `reserved` adds its worst case to the day's row of `x_api_spend` and to the Item's row of `x_api_item_spend` in one guarded batch. The batch writes nothing when either sum would pass its limit. So two reads of one Item cannot both pass the Item limit, and a failed write leaves both rows as they were.
- The Item's row keeps what the Item spent on that UTC day across retries and restarts. The planner plans only requests that fit the rest of the Item limit and of the day limit, and fits a search page to the money left. Below 10 posts, X's smallest page ([full-archive search](https://docs.x.com/x-api/posts/search/quickstart/full-archive-search#common-parameters)), the read stops.
- A reservation settles on the UTC day it was reserved on. The day is taken after the 1 s wait between searches, just before the reservation. A request that leaves in the moment after 00:00 UTC is therefore counted on the day before. Only the requests in flight at midnight can fall on the wrong day.
- After the answer, `settled` writes the charge to both rows in one batch. One function, `chargeOf`, decides the charge. The ledger never counts less than X can bill: an answer that X's docs call unbilled counts 0, and every other answer keeps its worst case ([decisions and evidence](decisions-and-evidence.md#what-the-x-api-counter-counts)).

| What happened | Counted |
|---|---|
| Never sent: the request was cancelled before it started, or, on the container, the connection was refused or the host name did not resolve (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`) | 0 |
| X answered with a 4xx status | 0 |
| X answered 200 with a body of the documented shape | the posts in `data`, the distinct posts in `includes.tweets` and `includes.posts`, and the users in `includes.users` |
| X answered 200 with a body that is not JSON, has no `data`, `errors` or `meta`, holds an `includes` collection the counter does not know, or is a search page whose `result_count` differs from its posts | the worst case |
| X answered with a 5xx or another status, the answer was cut or could not be read, or no answer came, such as one past the 15 s deadline | the worst case |
| A usage read or a balance read (Verify) that X answered 200, answered with a 5xx, or did not answer | 0.20 USD |

- The Worker's `fetch` names no cause for a failed connection, so there every request that was started and got no answer keeps its worst case.
- A usage read and a balance read are not priced on X's pricing page. Each is reserved at 0.20 USD, the highest charge on that page. Verify refuses with `day-limit` when the day has no room left for it.
- Before the post is read, a limit that leaves no room for the lookup makes the job wait until the next UTC midnight (`x-api-budget`). This holds for the Item's limit and for the day limit.
- Before the post is read, a 429 makes the job wait until `x-rate-limit-reset`, or 60 s when the header is missing or past (`x-api-rate`). A 402, and a 429 with the `usage-capped` problem, end the Item with `api-out-of-credits`.
- After the post is read, a limit, a 429 or another failure ends the read with what it holds, and the job is not retried. The thread follows [Partial threads](#partial-threads), so missing replies show as not saved. Several jobs share X's limit of 1 search a second, so a bulk Import can meet a 429 on a search.

#### Outcomes and notes

| X's answer | Note |
|---|---|
| No token saved | `api-not-set-up` |
| A token the Instance cannot open | `api-key-unopened` |
| 401 | `api-key-rejected` |
| 402, or 429 with the `usage-capped` problem | `api-out-of-credits` |
| 403 `client-not-enrolled` or `client-forbidden` | `api-not-enrolled` |
| 403 for an address not on the IP allowlist | `api-ip-blocked` |
| Another 4xx | `api-refused` |
| 5xx, or no answer | `api-unreachable` |
| An answer that is cut, names another post or holds no thread | `api-answer-unreadable` |
| 200 with a `resource-not-found` or `not-authorized-for-resource` error for the post | `x-post-absent` |

A deleted, protected or suspended post answers 200 with an error entry and no `data`, as probe S3 measured. Probes S1 to S3 saw only 200 and 503, so the rows for 401, 402, 403 and 429 follow X's docs and have no run ([Open items and unverified claims](open-items-and-unverified-claims.md)). Each read logs `x-api-read` with its requests, posts, users, micro-USD and how it ended, and never the token.

#### The daily usage read

Once a UTC day while a token is saved, the schedule runs `readXApiUsage`. It claims the UTC date in `scheduled_runs` before it opens the token, so only one tick a day reads, and a tick that holds no claim does nothing else. It then reads `GET /2/usage/tweets` through `meteredGet` at 0.20 USD and logs `x-api-usage`. When the day's limit has no room left for those 0.20 USD, it sends nothing and logs `over-limit`, and the claim keeps the next read to the next UTC day. The line holds X's count of yesterday's posts and the Instance's own count of yesterday's posts and users, each apart. X's count is kept in `x_api_spend.x_posts`. The endpoint answered 503 in 3 of 3 probe runs. A failed answer logs `no-data` and stores no X count. A 5xx or a missing answer keeps the 0.20 USD counted, a 4xx counts 0, and in both cases the day's read is used.

#### The daily check of stored posts

`runXCheck` runs at the end of each sweep claim, beside `readXApiUsage`. Two rows of `x_checks` hold the checks: row 1 the daily batch job (`schedule`), row 2 the last Check now (`manual`). A row holds a run id that fences every write of that run, the state (`claimed`, `running`, `done` or `failed`), the compliance job's id, the start, last touch and end times, the slice of ids and its age bound, the ids sent, looked at, removed and refreshed, a cursor, the download attempts, the reservation and the balance read before the job, and the failure reason. The batch job is due when row 1 is missing, a `done` run did not start today (a `done` run of the older slice is due at once), a `failed` run ended at least 1 hour ago, or a `claimed` run was last touched more than 10 minutes ago. While row 1 is `running`, each tick only steps the job. A write of a run that another run replaced matches no row and does nothing, so a late request cannot overwrite the newer record. Settings shows both rows, each apart from the other.

- **Ids.** `storedPostIds` is the union of the id in the address of each X Item that has post text (`https://x.com/i/status/<id>`), each `thread_comments.id` of an X reply, each id in the `quotes` of `threads.x_attribution` and each id in `threads.follow_up_ids`, which the thread owner fills from the Author thread's follow-ups. A slice takes the ids below or from a snowflake bound (`snowflakeBefore`) that is one year before the run that split them.
- **The batch job.** `startedBatch` claims the run (`claimedRun`), reserves `ids × X_API_BATCH_ID_MICROS` plus two usage reads against `x_api_settings.check_limit_micros` (`reservedBatch`), reads `/2/usage/credits` (`balanceMicros`) and stores the balance, creates the job with `createdJob` (`POST /2/compliance/jobs`, type `tweets`, name `threadsift-<id>`, the id stored in `x_checks.job_name` by the first scheduled run and kept for every later run) and stores its id with `recordedRun` before it sends the ids with `uploadedIds`, so a restart finds the job. A 409 means X holds an active `tweets` job: `activeOwnJob` lists the active jobs and adopts the one with that name, and the run ends `job-conflict` when there is none or more than one. A job of another Instance on the same X app has another name and is never adopted. `steppedBatch` reads the job with `readJob` and acts on its status: `created` sends the ids again (the upload address of a job lasts about 15 minutes, then `upload-expired`), `in_progress` waits, `complete` downloads the newline-delimited JSON from `download_url` with `downloadedResults` (a 401 or 403 on the byte path, or a passed `download_expires_at`, is `download-expired`; a line that is not a result is `result-unreadable` and nothing is applied; a transient failure counts an attempt and ends the run after 6), and `failed`, `expired` or any other status ends it `job-failed`. The run's 40-hour limit is checked before the token is read. `cancelledQuietly` cancels the job of an ended run and reports a refusal of the cancel. An upload or download address on another origin than the Instance's X origin is refused, so the Bearer token only goes to X. A line with `action` `delete` is a post X no longer shows to the app, `rehydrate` a post that changed, and `scrub_geo` is ignored. A stored id with no line is current. When X ends a `scheduled` run `job-failed` or `timed-out`, `scopeAfter` makes the next run the slice of posts older than a year and the one after it the rest. The reservation is settled when the run ends, by `settledReservation`: it reads the balance again and gives back the reservation less the fall of the balance (`chargedMicros`). The shared codec of the job and result lines, and the builders of the five calls, are one shared codec in the contract folder, which probe S7 uses too. Probe S7 measured one job of 10 ids: no change of the balance, 1,942 s from create to complete, a 272-byte download.
- **Check now.** `startedManual` claims row 2 and `lookedThrough` reads the stored ids 100 at a time with `lookedUp` (`GET /2/tweets?ids=`), because the batch job's latency is too long to remove a post at once. An error entry of the type `resource-not-found` or `not-authorized-for-resource` (the reader's own test for an absent post, `isAbsentProblem`) makes the id a `delete`. It finds no edit. Each group first reserves `ids × X_API_POST_MICROS` in `x_api_spend.check_micros` with `checkReserved`, sized to the room under `x_api_settings.check_limit_micros` on the current UTC day (`lookedChunk` reads the day and the saved limit for each group), and `checkReleased` gives back what `chargeOf` shows X did not bill. A group applies its removals and moves the cursor before the next one starts. A group that does not fit ends the run `over-limit`, and the next run starts after the cursor. The request stops after about 20 seconds; a run whose last touch is older than 60 seconds is continued by the tick (`continuedManual`). `meteredGet` and the Item and day limits do not see these columns.
- **Removal.** `withdrawnPost` runs in one `heldBatch`, which does nothing while a Restore holds the library, so the run stays `running` and a later tick applies the result. It queues the overview run of the Item's old Topic through `departingOverview`, the same start a delete uses, and removes the stored overview text of that Topic in the same write, queues the Vault mirror notes of the Item, its Topic, the Index, its Log months and the Items that link to it through `STALE.itemDeleted`, closes its jobs, deletes the Item's search parts of the post text, title, Digest, Summary, Tags, comments and Highlights, then the Log entries that name it, its Highlights, Related Items in both directions, Tags, Digest, replies, thread, media and `x_verifications` row, the stored input and result of its AI tasks (`deletedUndigestedTasks`), and updates the Item: no post text, no title, no author, no posted date, no Topic, `fetch` `status` and the note `x-post-absent`, and a new generation. The same write retires the open Proposals and Pins that name the Item (`retiredAbout`, the Proposal lifecycle) and every ready or running Export (`retiredExports`: `failed` with `x-post-removed`). Its files in storage, and the files of the retired Exports, are removed afterwards (`deletedFilesQuietly`), best effort, because the rows no longer name them; `cleanFiles` sweeps the files of an Item that a failed removal left, and `cleanExports` the objects of a failed Export, and `demoTick` runs `cleanFiles` too. The Note and Read state stay.
- **Replies and the rest.** A gone quote, a gone Author thread follow-up and a gone Kept comment are withdrawn like a gone post (`withdrawnPost` with `refresh`) and then open a fetch job through `reopenedFetch`, which runs under the reader's own limits and meters its reads like any Paste. A gone reply that the Digest did not keep goes through `droppedReplies`: the reply, its Highlights and its comment search parts leave in one write, and `STALE.itemChanged` marks the Item's notes stale. An edited post opens the fetch job without the withdrawal. Applying the same results twice is harmless: a second withdrawal finds nothing left to remove, and an Item has one open `fetch` job at a time (`jobs_one_open_per_item_kind`).
- **Log.** `x-check` has `phase` `start` (a refused start, with its reason), `started` (the batch job's start, with `trigger` and `ids`) and `ended` (with `trigger`, `ids`, `removed` and `refreshed`, or a `reason`). The ended line of a run that removed a post has `removed` above 0.

#### Digests

Text read through the X API reaches the owner's Provider like the text of any other Item. The Digest, the Related Items pick, the Topic page overview, the weekly Proposals, the catalog of Topic and Tag names that a Digest of another Item carries, and the Provider comparison tool take such an Item as they take any other ([Providers](../guides/providers.md), Compare Providers).

`threads.x_api_read` still marks a thread the X API reader stored. No Provider check reads it, so it does not decide which Items an AI task takes. The Export keeps it as the origin of each thread, so a hold that returns can name these Items without a backfill.

The [X API token guide](../guides/x-api-token.md) tells the owner to name the step that sends post text to a Provider in the app's description first. X has not confirmed the step in writing for Threadsift, and the owner's decision to send the text rests on the answer of X staff that [X developer terms](decisions-and-evidence.md#x-developer-terms) quotes.

#### Settings routes

`/api/settings/x-api` has five routes, all for the signed-in owner only:

- `GET` answers the token state, the limits and today's spend.
- `PUT` saves the token sealed like the other keys. The token must be 1 to 4,096 printable ASCII characters with no space (`HeaderSecretSchema`), because it goes into the `authorization` header.
- `DELETE` removes the token and keeps the limits.
- `PUT /limits` saves the limits.
- `POST /verify` checks the token with one `GET /2/usage/credits` through `meteredGet` and answers the balance.

No route returns the token.

### The check against X

The Grok Bot and grok CLI routes store the parsed thread unverified and unpublished and queue one `x_verify` job (`xVerifyHandler`). The X API route skips this check, because its answer is X's own data. The Item shows nothing of the thread until that job publishes it.

```text
CLI or bot answer
      |
      v
stored unverified (x_verifications)
      |
      v
x_verify job: one oEmbed request per post, in slices
      |
      +-- X unavailable: wait, retry the x_verify job only
      |
      v
all posts judged: publish the joined text (post, quotes, author thread, photos)
```

- `x_verifications` holds the thread, its Digest, a `revision`, and the `judged` map of post id to verdict. The job's progress save (`savedProgress`) and the write that ends the check (`forgotten`) match the row by its revision. Every write of content for the Item (`closeItemJobs`) closes its `x_verify` job and deletes the row in the same batch, so a waiting check cannot overwrite newer content. `queuedVerification` stores an X answer and, in the same batch, closes the Item's open `x_verify` job and opens a new one with a new id, so a runner still inside the old job loses its claim and the new job never writes under the old job's file keys. The revision of an open job's row therefore never changes. `revision` rises only when an answer replaces a stored row, as when the fetch of an Item pasted again reads the post while a check is open. A Grok Bot answer goes through `closeItemJobs` first and stores revision 0.
- A thread whose JSON after reply selection exceeds `MAX_ROW_BYTES` is refused with a 400, because the row is one value under D1's 2 MB limit.
- The job asks X's public oEmbed (`GET https://publish.x.com/oembed?url=https://x.com/i/status/<id>&omit_script=1`, no login) per post, in slices of at most 40 planned requests, the root alone first. The root takes a slice of its own, and each other post plans 2 requests plus one for each link, up to 20 (`MAX_LINKS`). The 40 was chosen under the Workers Free plan's 50 subrequests per invocation. The Cloudflare target needs Workers Paid, which allows 10,000 ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), so the 40 is not forced, and no other value was measured. The first 429 or other unavailable answer stops the slice. The oEmbed slice runs under a 90 s signal (`X_VERIFY_DEADLINE_MS`). The publish then runs its checks under no signal, and a second 90 s signal bounds only the media storage of its settling step. The post text write takes none. One attempt can run both signals, so the claim lasts the 90 s plus `CLAIM_MARGIN_MS`, 210 s in all ([Jobs, leases and the schedule](jobs-leases-and-the-schedule.md)).

The rules are exact, with no similarity and no length guess.

- **Existence.** A post must exist on X under that id and author (the handle in `author_url`, compared without case). A 404 or 410 means X does not show it. A 403 means the same only when its JSON error exactly matches the recorded protected-post response ("Sorry, you are not authorized to see this status."). Any other 403 is unavailable.
- **Whole posts.** The stored text must equal X's text after one normalisation: white-space runs collapse and `<br>` is one separator. X drops the line break before a mention anchor that follows text with no white space, so that anchor reads as a separator. A mention joined to the word before it (`with@name` where X shows `with @name`) stays rejected.
- **Links.** A media link is ignored only when X's answer has the media anchor. Every other link must agree with the anchor in the same position, by `href`, by display text, or by the address its `t.co` link redirects to (one request that stops at the first redirect).
- **Cut posts.** A cut is recognised only by text that ends in U+2026, optionally followed by links, with a weighted length of at least 250 before the mark (`MIN_CUT_HEAD`, from recorded cuts). The weights are those of [twitter-text v3](https://github.com/twitter/twitter-text/blob/30e2430d90cff3b46393ea54caf511441983c260/config/v3.json): most Korean, Japanese and Chinese code points count 2, each link 23, each emoji sequence 2. The emoji sets come from the runtime's Unicode data, so Node and workerd may differ on the newest emoji. The stored text must start with the text before the mark, and the rest is stored unverified and counted.
- **Replies.** A reply can start with recipient handles that oEmbed omits. After any leading whitespace, each handle must be a whole `@name` followed by whitespace, with 1 to 15 ASCII letters, digits or underscores. The remaining text must be nonempty and agree with X. A mention X shows stays. The job saves the text without the removed mentions, with its verdict, before the next slice. A failing reply is dropped and counted, its replies move to the nearest reply that stays (or to the post), and the post's reply count is raised to at least the replies received plus those dropped.
- **Not checked.** A Paste with `content` (the caller's own statement), the tail of a cut post, media, anything oEmbed does not return, and the Digest that comes with an intake answer.

When X does not answer (a timeout, a 429, a 5xx, a redirect or any 403 other than the protected-post response), a post stays without a verdict. The slice saves its progress and waits with `x-verify` and the existing retry delays. It counts an attempt only when X was unavailable, and a slice that made progress runs again at once. On the last attempt the job ends `unreadable` on both routes (`x-verify-refused`) and shows nothing of the thread. A retry retries only the `x_verify` job, never the CLI or the bot. X's [oEmbed reference](https://docs.x.com/x-for-websites/oembed-api) lists "No" for both "Requires authentication?" and "Rate limited". Whether X's developer policy covers this use is unverified.

When the check refuses the root of a CLI answer, the job discards the answer and queues the next fetch after the existing delay. The bot route and the last CLI attempt end the Item `unreadable` with `x-unconfirmed` and keep any previously published thread.

### Author thread

`joinedAuthorThread` appends the author's follow-ups to the post text after the check.

- A follow-up is a reply that passed the check, by the post's author, whose parent is the previous part, or a rejected reply of the author whose parent leads to the previous part, so a rejected middle follow-up does not hide the ones after it. An author's reply to another person's reply never joins. A reply that an earlier CLI reader moved to the post because its parent was missing (`repairedParent`, never accepted from a Paste or the bot) never joins either.
- Each follow-up follows after a blank line while the joined text stays within 1,000,000 bytes (`INLINE_TEXT_BYTES`). Follow-ups past that limit are left out like a rejected one. A last line says a part was not saved.
- When the post text, its quoted posts and that line pass the limit, `joinedPost` cuts the post text at a whole UTF-8 character (before a word that holds a link) and drops every quoted post and follow-up. The text ends with a cut note, and the post is saved. A post with no follow-up and no quoted post whose text alone passes the limit is refused.
- The follow-ups stop being replies, so the reported count drops by the follow-ups and rejected parts. The count of joined follow-ups is stored as `threads.follow_ups`, and the fewer-replies comparison counts comments plus `follow_ups` on both sides.
- A Paste with `content` joins the same way with every reply kept. Its text is not checked, so it gets the not-saved line only when the byte limit leaves a follow-up out.

### Replies kept

Every reader keeps the most important replies by the 80/20 rule the owner chose. The cut runs before the check, so the check asks only for replies the Item keeps.

- Replies rank by likes, then by their own reply count (zero for the bot, which omits it; X's `reply_count` for the X API), then by the older id. On a fresh read the cut selects the smallest set of ranked replies whose likes reach 80% of the ranked replies' likes (`X_REPLIES_LIKES_PERCENT`), never fewer than 20 (`X_REPLIES_MIN`) and never more than 40 (`X_REPLIES_KEPT_MAX`). When fewer replies qualify than the minimum, every reader keeps all of them. The minimum makes the Item read as a discussion, not as its top few, and the maximum bounds the number selected by rank. The Author thread and fetched ancestors are kept in addition to that selection. Neither number is measured against the Digest ([Decisions and evidence](decisions-and-evidence.md), X replies read by the Grok CLI).
- Author-thread replies (`authorPartsOf`) are not ranked and count toward neither the likes total nor the limits. The cut runs before the check, so when the first follow-up fails, a later one that the cut dropped for few likes is not joined.
- Bot intake also keeps replies that the Digest names in `keptComments` (the bot's Digest, otherwise the pending one), even below the cut, so a bot read can keep more replies than a CLI read of the same link. Verification still checks every selected reply.
- A kept reply keeps its fetched ancestors on top of the limit, so the Reader draws the thread above it.
- Replies with empty text or the CLI placeholder `(No text content)`, and replies whose parent id is older than the root or at least as new as the reply, are not ranked, because verification rejects them.
- When the cut drops a fetched reply, the post's reported reply count rises to at least the replies fetched, so "Further replies weren’t saved." shows.
- The cut keeps at least as many posts as the Item holds (`storedReplyCount`), because refusing a thread with fewer replies than the stored one would otherwise reject a refresh that read the same replies. The owner chose that this floor wins over the maximum, so an Item stored with more than 40 replies keeps that count.

#### Partial threads

A run reads a few dozen replies at most. Every X thread follows two rules, whichever route it came from.

- When the post's reply count is larger than the replies in the thread, or unknown while replies exist, code (never the model) appends a `more` row, which the Reader shows as "Further replies weren’t saved." (`entriesOf`).
- A thread with fewer replies than the stored one never replaces it. The database decides at commit time (`holdsAtLeastStored` in each route's precondition). `publishThread` refuses a Paste with 400, and the CLI and the intake are refused with `x-fetch-refused` and `fewer-replies`. An owner who wants a smaller thread deletes the Item first.

### Quoted posts

`post.quoted` holds the chain the post quotes, in order. The grok answer schema requires it, so the run states the chain, empty or not.

- `x_thread_fetch` shows a post's quoted post inside its own result, so the run reads the next level by calling it again for the last quoted post. A post that only a reply quotes is never added. The cap is 5 (`X_QUOTES_MAX`), because each level costs the run one call and the check one oEmbed and one `t.co` request. The Grok Bot skill asks the bot for the chain with the same cap.
- Each quoted post gets an oEmbed request by its own id and the same rules. The ids must fall along the chain (each below the id of the post that quotes it) and differ from every other id of the thread, or the answer is refused (`checkedQuoted`) and a Paste with such a chain answers 400.
- A post that quotes another ends its oEmbed paragraph with the quote's own `t.co` link, which the stored text does not hold. The check ignores that link and asks for its address, then compares the status that link leads to with the next listed quoted post. When they differ, that quoted post is judged `rejected`. When the link leads to a post that no listed quoted post follows, that id is judged `rejected` too, and the join reads it as a quoted post that was not saved. A post with no link at all cannot quote, so a quoted post listed after it is rejected. A cut post shows no quote link, so the quoted post after it is accepted on its own check.
- The leading quoted posts, up to the first one judged `rejected`, go into the post text right after the post's own text and before the author thread, as nested Markdown block quotes (`joinedPost`). When a quoted post failed, did not fit or was left out, one line (`Quoted posts were not saved.`) stands where it would stand, and its room is kept before the quotes are fitted. The follow-ups fit after the quotes.
- The quoted text is part of the post text, so the Digest, search, the Reader, the export and the Vault mirror read it. The Digest takes the first bytes up to the AI input cap ([AI tasks and Providers](ai-tasks-and-providers.md), Measured Digest input budget), so a long post and thread lose the end of the thread before a quoted post.
- A refresh whose read lacks a quoted post that the Item held saves the line in its place. There is no stored count to compare, as there is for replies, so the owner pastes the link again.

### Images

The post, each quoted post and each reply carry `images`, the addresses of their photos.

- The CLI run copies them from the `Media` lines of the tool results (a video lists only a `video.twimg.com` address, so a video is not kept). The Grok Bot sends photos in its intake answer, which `XBotThreadSchema` takes. No run has read them through the bot's own tools yet ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- An address is kept only when it equals its parsed form, is an `https://pbs.twimg.com/media/` address and is at most 4,096 bytes (`isXImageUrl`). The join writes each address as a Markdown image, so an address that equals its parsed form cannot carry Markdown into a post the check has already judged. Downloads accept redirects only to the same host under `/media/` or `/profile_images/`.
- Only the X API lookup and replies search request the display name and profile picture on their existing author expansion. The fetch job stores pictures under the Item's file route. The shared image budget takes the root author's picture first, then quoted authors, then reply authors in stored order, then post photos. A profile picture never supplies the Grid Cover. X's default picture on `abs.twimg.com` is not fetched, so the Reader shows the neutral tile.
- The Grok Bot, grok CLI and Paste accept a handle and refuse both identity fields. The Extension supplies neither field.
- The X API reader takes photos from the `attachments.media_keys` expansion and keeps a `photo` with its `url` (`photosOf`).
- Every reader keeps photos only on author-thread replies. A Paste carries none, because `XThreadSchema` takes `images` only empty.
- The join puts each photo after the text it belongs to: after the post, inside the block quote of its quoted post, and after each follow-up. A post with an open code fence or an open HTML comment, `script`, `pre`, `style` or `textarea` block gets it closed first, or it would swallow the photo. A post of only photos has the tool's `(No text content)` placeholder replaced by an empty text, so X's answer, which holds only the media link, matches. Its title is `@<handle>`.
- `storeMedia` stores the photos at publish like an Article's images ([Media](data-model-outline.md)), inside the settling step of the `x_verify` publish and its 90 s signal, or of the X API route's publish under the fetch job's 120 s signal (`FETCH_DEADLINE_MS`). A photo that cannot be stored, or one past the 20 of the Item (`ITEM_IMAGES_MAX`), becomes the line `A photo was not saved.`.
- oEmbed holds the `pic.x.com` link of a post with media. A post with stored photos whose oEmbed answer has no media link loses its photos, and the check records `no-photos:<post id>` in `judged`. Which photo belongs to which post is not checked.

### Outcomes and notes

Outcomes map to existing fetch results only. When `structuredOutput` is null, the CLI reader parses the last JSON object at the end of `text`, and the final object wins.

| Situation | Attempts left | Last attempt |
|---|---|---|
| Answer the schema refuses | Wait `x-reread`, read again | Ask oEmbed once: absent gives `status` with `x-post-absent`, otherwise `unreadable` with `cli-failed` |
| `found: false` | Ask oEmbed once: absent gives `status` with `x-post-absent`, otherwise wait `x-reread` | Same, but otherwise `unreadable` with `cli-failed` |

- `outcomeOf` maps the run's end to a result and a category. `internal` marks an error of our own code, logged as `x-fetch-error` with the error's class and errno code and no message. `x-fetch-refused` names every category and the exit code and holds no output.
- The Item stores the cause of an `unreadable` result, or `x-post-absent`, in `items.x_note`. Every write of a fetch result sets it in the same statement, so a later successful fetch clears it.
- A Link-only Item with `x-unconfirmed`, `cli-failed` or `bot-timed-out` offers Try again. A Bot timeout also offers Try again for an earlier saved thread. Every other `unreadable` and `status` result leaves no retry button, so the owner pastes the link again after signing in.

### Sign-in state

`GET /api/settings/x` answers the reader choice, the state of each reader and the reader `auto` uses now (`readXSettings`).

- The first line of `grok models` gives the CLI hint. `You are logged in with grok.com.` is `signed-in`, `You are not authenticated.` is `signed-out`, and any other line or a timeout is `unknown`. `not-proven` is for a different version or a binary that failed the check.
- **Renewal after the banner.** `grok models` renews an expired login on its own and prints the signed-out line while it does, so after a first `signed-out`, `readSignIn` runs it once more in fresh per-run folders with the same `GROK_AUTH_PATH` and returns that result. Both runs share one 15 s bound, and the version check has its own 15 s in parallel, so both fit the 20 s page deadline.
- A known result with a version stays cached for 10 s, long enough that reloads start no second pair of processes and short enough that a sign-in shows within a reload.
- The app never reads, copies or returns `auth.json`.

### Supplied X thread

`POST /api/items` with `content` for an X link is exactly one JSON text (`saveThread`). A second text, `page` and `fill` answer 400.

- `XThreadSchema` defines the shape. Every id is a digit string with no leading zero, because status ids are above 2^53. A handle is letters, digits and underscores only, so no `@` or space reaches the Reader's byline or the OP comparison. `images` stay empty. A supplied display name or profile picture URL is refused.
- `parseXThread` returns the same `ParsedThread` as the Reddit parser, so `publishThread`, the content generation, the closing of open fetch jobs and the Digest opening are the Reddit code. The bounds are the Reddit parser's plus 500 replies (`X_REPLIES_MAX`).
- The title is the first line of the post text, cut at a word to 120 characters (`postTitle`), until a Digest gives a clean one. `archived_at` is null.

## Other

A Link-only Item with the page's `<title>` (`readTitle`), or Defuddle's title when the page has none, and no AI task, because there is no text to digest.

## One hop

A Reddit post's Digest also reads the page the post links to, when that page is an article or a GitHub repository.

- `chooseCandidateLink` picks one link per post when the thread is saved: the post's `url` (Reddit's link target), otherwise the first link in the post text (images excluded). A link must be `http` or `https`, at most 4,096 bytes, and not a Reddit or X link, a `redd.it` media host, a video host or a refused address (`isRefusedLink`). A failing link is skipped for the next. A self post's `url` is its own permalink, so it is skipped. A saved Reddit comment, an Article, a GitHub repository and the Extension's Reddit `page` fallback get none. Every way a Reddit thread arrives sets it, because they share `parseRedditThread`.
- The hop runs in the Digest job before the model call (`hoppedPage`), not in the fetch job, because a thread saved with `content` closes the Item's open fetch jobs. The hop calls `fetchLink`, so the Article and GitHub fetchers, the fetch guard, the saved GitHub token and the GitHub cooldown apply as for a pasted link. Plug-ins are asked about an Item's own link only. The hop has its own fetch-deadline signal and a fixed GitHub `attempts` of 1, so AI retries do not change GitHub backoff.
- Only Article text or a non-empty README counts as linked text. A refused address, a timeout, a non-2xx answer, a page that is not an Article, a repository without a README, a GitHub `waiting` answer and a `github-token` answer each give none. The Digest still runs on the post and the Kept comment candidates, and the hop adds no attempt, failure or deferral. Nothing of the page is stored as Item records. The excerpt, its URL and title stay in the AI task's `inputs`, and Try again or a refresh fetches the page again.
- After the hop the job checks the generation, the pending Digest and the open fetch again before it spends a model call (`staleOutcome`). A stale run requeues at the same attempt count, so a refresh or caller Digest that arrives during the hop never receives the old result. A caller-sent Digest makes no hop and no model call. After a hop with no linked text and no other text, the run ends as empty input.
- `hasDigestSource` is the one predicate that job opening, the scheduling of older Items when a Provider is saved, the clearing of a pending Digest with no text, the Digest view and the retry action read. It counts a current-generation candidate when no caller Digest is pending, because a pending Digest publishes without a hop.

## Plug-ins

Container only. The loaded plug-ins are the registry `Ports.fetchers`. A self-hoster's fetcher is an ES module whose default export is a `Fetcher`: `matches(url)` returns a boolean, and `fetch(url, { signal })` returns a promise of a page. `THREADSIFT_FETCHERS` is a comma-separated list of modules, and the container loads every one before it starts any work. The Worker loads none, because its bundle is built from the repository, so a plug-in there means a fork. A plug-in is trusted code of the Instance's owner, and nothing here sandboxes it.

- A plug-in returns `markdown`, `title` and optional `author` and `published`, the fields of the Extension's page without `videos`. A strict Zod object (`PluginPageSchema`) parses the answer, so an unknown field fails it. The serialized answer is at most 1,000,000 bytes (`PAGE_BYTES`), with no truncation. An empty `title` ends the fetch `no-title`. The context carries the deadline signal only: no database, file store, sealer, `Network` or `Ports`.
- The core asks `matches` only for a link that takes a page: never an X or GitHub link, and never a Reddit link that is not a post or comment, because a page there would lose the repository or post kind. A Reddit post or comment is asked only while the Item holds no thread, and its page publishes through the Reddit page path ([Supplied page](#supplied-page)). Every other link publishes through the sent-page path: 100 words or more become an Article, fewer a Link-only Item with the plug-in's title. A video-host link keeps the title-only publication. A short link is asked by its resolved address.
- Before any `matches` runs, the loaded wrapper refuses a name under `.localhost` and a literal address that is non-global or assigned to a host interface (`assertPublicHost`), then resolves the host and applies `publicAddressesOf`, the classification of the container's connect-time `lookup`. A host that resolves with no allowed address ends the fetch `refused`. A host that does not resolve is still offered, because the plug-in may know it. The check covers the link a plug-in is asked about, not the plug-in's own network calls.
- `readJob` asks the plug-ins before the built-in route, in listed order, only for a job with no Extension page, which wins over every plug-in. The first `matches` that returns `true` fetches, and nothing else runs for that link. The answer reaches the Item only through the fetch job's guarded finishing batch ([Jobs, leases and the schedule](jobs-leases-and-the-schedule.md)), so an answer that arrives after the job was closed or taken over publishes nothing.
- `matches` must return the boolean `true` or `false`. A thrown error, a Promise or any other value is a plug-in failure, and so are a thrown or rejected `fetch`, an answer that fails the schema and one over `PAGE_BYTES`. Each ends the fetch `unreadable` without trying later plug-ins or the built-in route, so a broken plug-in shows as a failed fetch and not as quietly different content. `unreadable` keeps earlier content, Highlights and Note.
- A plug-in runs in the app process with the Instance's environment, files, database and `THREADSIFT_SECRET_KEY`. The container runs up to 4 jobs at once (`CAPACITY.jobs`), and a retry or lease takeover may call a plug-in again for one link, so exactly-once is not promised. Its own network calls do not pass `guardedFetch` ([Private addresses](#private-addresses)).

### Deadline

The plug-in gets the fetch job's deadline signal. `pluginPage` calls nothing when the signal has already aborted, so a throwing matcher cannot turn an expired deadline into `unreadable`. Otherwise it races the answer against the signal. Only that signal aborting gives `timeout`: a matcher that throws after the signal aborted and a signal that aborted before the plug-in's `fetch` starts (which is then not called) give it too. An `AbortError` thrown while the signal is open is a plug-in failure.

The deadline stops the app waiting, not the plug-in: a synchronous loop, a runaway allocation, a timer or `process.exit()` still reach the whole process. Process isolation is not built, because the spec gives no isolation promise ("at their own risk").

### Loading

The loader runs first in `startNode`, before the CLI runners, the job loop and the listener, and lives in the Node target because the core folders refuse a computed `import()`.

- An entry is an absolute path, or a `file:` URL with an empty or `localhost` host and no query or fragment. Any other entry, a missing file, a directory, an empty entry and two entries with the same real path fail the start. Zod checks the default export (`z.function()` would wrap the function and check nothing).
- A failure throws one error with the module as written, a fixed stage word (`specifier`, `file`, `import`, `shape`) and the failure's class name, so the module's own error text is not printed.
- The import has 30 s (`IMPORT_DEADLINE_MS`, half of the 60 s the start check waits), so a module whose top-level `await` never settles fails the start with `TimeoutError`.
- `.mjs` (recommended) or `.mts` work. `.js` and `.ts` follow the nearest `package.json` `type`. `.ts` runs on Node's type stripping, so it takes only erasable syntax, explicit import extensions and no `tsconfig.json`.
- Loading happens at start only, so adding or removing a module needs a restart. No screen lists plug-ins, and the start-up lines (`fetcher-loaded`) are the record.
- Each plug-in failure writes one `fetcher-failed` line with the module as written, a fixed stage word (`matches`, `fetch`, `page`, `size`, `timeout`) and the error's class name, and no URL, message, stack or page content. Plug-in code can call `console` itself.

## URLs and short links

One normalizer (lower-case host, no `www.`, tracking parameters dropped, short links followed) gives each Item its identity.

- A redirect to Reddit or X stops without a request, so the oEmbed-only and X no-request rules ([Spec](../spec.md), Product) hold for a short link or a redirect. The pasted URL stays the identity, and the answer is `redirect-stopped`. The 21st redirect answers `redirect-limit` even when it points to Reddit or X. One hop is the exception: a short link that redirects to a Reddit share link sends that share link's own request, with the share-link policy below, and the Item follows the share link to the post or comment. That hop is one request that follows no redirect, so a short link sends at most 21 requests, the first and one for each of 20 redirects, whether or not it ends on a share link.
- A short link (`SHORT_LINK_HOSTS`) or a Reddit share link is the only redirect that changes an Item's identity. Its final URL becomes the Item's URL, and the short link is recorded as an alias ([Short-link aliases](data-model-outline.md#short-link-aliases), which also says what a failed resolution saves). `resolveShortLink` reads no body on a hop that is not a short link host, because the fetch job reads the page, so a page that stalls after its headers still resolves. A short link that already has an alias is not resolved at all, unless the alias's address is a Reddit share link, which names no post or comment and so counts as not resolved ([Short-link aliases](data-model-outline.md#short-link-aliases)). Any other redirect only decides where the title comes from.
- A final dot on a host (`x.com.`) is dropped before any of these rules.
- A Reddit share link answers a redirect without a login, a cookie or a challenge: a 301 to `/r/<community>/comments/<post>/<title>/` for a post, or `/r/<community>/comments/<post>/comment/<comment id>/` for a comment (32 of 32 links checked on both targets). An unknown or removed code answers 307 to the community root, `old.reddit.com/r/<community>/s/<code>` answers 302 to a login page, and `reddit.com/s/<code>` answers 301 to a page that answers 200. Those links are saved as pasted.
- A page from a short link host that ends the chain as HTML with a `<meta http-equiv="refresh">` of delay 0 counts as one more redirect, per the HTML standard's [shared declarative refresh steps](https://html.spec.whatwg.org/multipage/document-lifecycle.html#shared-declarative-refresh-steps). The target goes through the same address, Reddit and X, `http(s)` and 20-redirect checks, and a page on any other host is never followed this way. tinyurl.com needs it, because it sometimes answers an old link with a 302 to a preview page whose head holds the refresh.

## Private addresses

A pasted link, a one-hop link or a redirect could point a fetcher at the server's own network, and the page would then be stored, served over MCP and mirrored to GitHub. So every request to a pasted address goes through `guardedFetch`. The one exception is a plug-in's own network calls (the images in its Markdown still download through the guard).

The guard follows redirects by hand and checks each hop before it connects. The `Network` port makes one request per call without following redirects: the container's adapter is `node:http` and `node:https`, and the Worker's is the global `fetch` with `redirect: "manual"`. On Cloudflare, that `fetch` answers a host that does not resolve with Cloudflare's own `530` and the body `error code: 1016`, so `originFetch`, which the Worker's adapter uses, turns that answer into a network failure, and a new Item ends `failed` as on the container.

- A literal address is allowed only when it is global unicast and outside every block of the IANA special-purpose registries whose Globally Reachable value is not True, plus multicast and the reserved IPv4 block. The guard also refuses `2002::/16` (6to4), decodes the IPv4 address embedded in `64:ff9b::/96` ([RFC 6052](https://www.rfc-editor.org/rfc/rfc6052)), and refuses `64:ff9b:1::/48` whole, because the registry marks it Globally Reachable False. Blocks whose registry rows hold a True sub-block (`192.0.0.0/24`, `2001::/23`) are refused whole. The URL parser turns `2130706433` and `0x7f.1` into `127.0.0.1` before the check. `localhost` and every name under `.localhost` are refused by name ([RFC 6761](https://www.rfc-editor.org/rfc/rfc6761)).
- On the container, each hop also excludes addresses assigned to the interfaces visible to the Instance, including public IPv4 and global IPv6 addresses. The adapter reads the current interfaces for a literal and again when a name needs a connect-time lookup. It passes a `lookup` function to `http.request`, so the check runs on the addresses the connection will use, and the name is never resolved a second time. A name such as `localtest.me`, which resolves to `127.0.0.1` in public DNS, is refused after it resolves.
- A Worker deployed on Cloudflare cannot reach the owner's network, so there the check covers literal addresses and `localhost` only. The local Worker under `wrangler dev` runs on the owner's machine, so the missing name check matters there ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- A fetch that ends `status` writes one `fetch-status` line with `httpStatus`, the status of the last hop, and no URL, host or body. The Item keeps `status` without the code, so this line shows whether the host answered 404, 429 or 503.

### Limits

Every hop has an 8 s deadline from the lookup to the last body byte (`HOP_DEADLINE_MS`). The guard follows 20 redirects (the Fetch standard's own limit) and cuts the body at a cap after content decoding.

- An HTML page fetched for a pasted link is cut at the page reader's `maxHtmlBytes` (see [Article](#article)). A page of any other media type, the Reddit oEmbed call and the HTML of a short link host are cut at 512 KiB (`DEFAULT_BODY_BYTES`). A cut body is never read as an Article.
- The adapter passes `autoSelectFamilyAttemptTimeout: HOP_DEADLINE_MS` to `http.request`. Node gives every attempt except the last that time before it tries the next address. The last attempt has no attempt timer, and the hop deadline ends it. The cost is a host whose first address drops packets while a later one works: it uses up the hop and answers `timeout` on the container.
- A connection that never answers and a body that stalls after the connection is open both run to the 8 s deadline on both targets.

### Posting to the Grok Bot

`Network.post(url, body, signal, headers)` makes one POST without following a redirect, so a 3xx answers as a status. The core allows the saved address only as `allowedAiUrl(address, true)` (public `https`, no credentials, query or fragment), not by the container's own AI rule (`publicOnly: false`), which accepts `http` and private hosts.

- On the container, `lookup: globalAddressesOnly` refuses a name that resolves only to non-global addresses or addresses on the host’s interfaces at connect time, so a public name that resolves to 10.0.0.1 answers `refused` with no request sent.
- On both targets, `networkOver` refuses a literal private address and a name under `.localhost` before a POST (`assertPublicHost`), because Node skips `lookup` for a literal address. Both adapters send one header set (`User-Agent`, `Accept` and `Accept-Encoding: identity`, then the caller's headers, lower-cased). When the origin honours `identity` ([RFC 9110, section 12.5.3](https://www.rfc-editor.org/rfc/rfc9110#section-12.5.3)), an answer with a `Content-Encoding` the container cannot decode does not become `unreachable`. What a deployed Worker puts on the wire for `Accept-Encoding: identity` is unconfirmed.
- The Worker cannot check the address a public name resolves to, because Cloudflare resolves it, so a name that points to a private address is checked on the container only. Two more limits depend on the deployed Cloudflare network and are not enforced. Each stays a limit of the Worker target, because only the owner sets the address.
  - For a site proxied by Cloudflare, a port the proxy does not support is ignored, so `https://host:12345/` would reach port 443.
  - A Workers subrequest can only go to a URL, not to an IP address.
- The Worker sets the compatibility flag [`global_fetch_strictly_public`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public), so its `fetch` of a host on the owner's own Cloudflare account goes through Cloudflare's front door like a request from the Internet, where that zone's Workers routes and security settings apply, and not straight to the zone's origin server. On 2026-11-25 a throwaway Worker's `fetch` of another Worker on the same `workers.dev` subdomain answered 403 with `error code: 1003` without the flag and 200 with it, 3 of 3 runs each, and a Reddit `me.json` request through the session's request path, with the flag and the date 2026-11-19, answered 200 and named the account. A custom domain in the owner's zone was not measured.
- The key travels only in `Authorization: Bearer` and `X-Automation-Key`. The ping writes one `grok-bot-ping` line with no address and no key.
- A wrong key answers 401 and a routine id that does not exist answers 401 too, so a wrong id shows `wrong-key`. `not-found` and a 403 were not seen.
