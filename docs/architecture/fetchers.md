# Fetchers

A fetcher turns a pasted link into the content of an Item. A number on this page with no source named is our choice, not a measurement.

## Article

Pages that need JavaScript or a login come in through the Extension, because the Instance renders no pages. Defuddle's CPU cost is why the Cloudflare install needs Workers Paid ([Workers Paid](one-codebase-two-install-targets.md#workers-paid)).

- A page on a video host never becomes an Article, because a page there, such as the Vimeo terms, can have thousands of words. The host check uses the final URL.
- Defuddle gets a `fetch` option that refuses every request, because some extractors fetch extra pages with the global `fetch`, outside the guard. The guarded fetch cannot be passed instead, because the reader runs where no `Network` port exists (a worker thread on the container).
- The Worker's HTML cap lies between the largest page that stayed under the isolate's 128 MB and the smallest that passed it ([Decisions and evidence](decisions-and-evidence.md#worker-html-cap)).
- The Worker build points `turndown` and `@mixmark-io/domino` at their Node builds. The browser build of `turndown` needs a global `document`, which workerd lacks. It returns raw HTML in that runtime. esbuild resolves aliases from the project root, so both packages are direct dependencies at the versions `defuddle` resolves.
- Defuddle's Node entry is CommonJS. A direct dynamic import in the split build exposes its exports as a default object. Loading the ES module that imports `Defuddle` by name preserves the named export.

## GitHub

- The README request asks for the JSON form, because the raw media type returns no file name, and the fetch needs the name to tell Markdown from another format.
- `README_ANSWER_BYTES` holds a README of 512 KiB after base64 and JSON escaping.
- Relative links and images in a README stay unresolved, because the Reader refuses a relative URL.

### Rate limits

A 403 or 429 is a primary limit when `x-ratelimit-remaining` is `0`, and a secondary limit when the JSON `message` names a "secondary rate limit" ([GitHub's rate limit docs](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). `retryAfterMs` reads `Retry-After` as [RFC 9110, section 10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3) defines it.

### Cooldown and attempts

- The cooldown lasts one hour at most (`MAX_COOLDOWN_MS`), because every documented primary limit is per hour.
- Saving or removing the token clears the cooldown, because the token has its own limit.
- Verify token sends no request during a stored cooldown. GitHub may count `GET /rate_limit` against the secondary limit, and a Verify during a secondary backoff would add to the load that caused it.

## Reddit

### Request limit and session health

- A 403 from the `me.json` check means `blocked`, not `logged-out`, because Reddit answers 403 with the same network-security page to an altered session and to no session.
- A 403 on both a thread and `me.json` cannot tell a refused session from a refused network, such as Cloudflare's addresses, so one refused fill does not expire the session. The third distinct refused thread since the session last worked sets `expired`.
- An answer changes the session's state only when its request started after the state's last change. On the Worker the two times can come from two isolates whose clocks disagree, so a request from an isolate whose clock runs behind can count as older although it started later. Its answer then changes nothing, and a later Verify or Connect sets the state from a new request.

### Supplied thread

- A comment link's tree starts at the response's outermost comment, whose parent may be outside the response ([Reddit's `context` parameter](https://www.reddit.com/dev/api/#GET_comments_{article})).
- `SentCommentId` also accepts Reddit's fullname, `t1_` and the id, and stores the id without `t1_`. Reddit's own JSON names a comment that way, and Threadsift bot releases up to bot-v12 send that form.
- A `fill: true` save that fails its guard because the Item no longer waits for its thread is not rebuilt and retried, because the retry would never end.

### Supplied page

When the Item already has a thread header, the server refuses a page, because a page holds fewer comments than the saved `.json` and would drop them at the next Digest.

- An X or GitHub link, a short link, a Reddit share link, a Reddit link that is not a post or comment, and a refused link never take a page, because the Item's identity is the address such a link leads to and a page save resolves nothing.
- A `page` over 1,000,000 bytes is refused, because of the same D1 row limit as [Large text](database-and-search.md#large-text).
- A page save closes the Item's open `fetch` and `x_verify` jobs in the same batch, so a fetch that was running cannot overwrite the page.

## X

### Grok CLI

- Posts reach the model only as tool results, so a run can return an incorrect answer. That is why the check against X exists.
- The CLI has its own 2 slots (`CAPACITY.xFetches`), because xAI's quota is not Claude's or Codex's. Heavy posts took 90 to 110 s from the request, which is why the 120 s of other fetches is too short.
- The prompt's call limits are a request to the model, and a hostile post can override them, so the deadline and the 2 slots are the real bounds.
- The answer schema stays an object with a nullable `thread`, because the proven argument list (`PROVEN_ARGUMENTS`) is the one probed.
- `limit: 10` is the largest limit of `x_keyword_search`.
- The tool's `Top` mode is not ordered by likes, while `min_faves` filters exactly, so the run searches one band of likes at a time in `Latest` mode. On a post with tens of thousands of likes the first bands fill their pages with the band's latest replies, not its most liked. `max_id` is inclusive, so a band yields at most 19 distinct replies.

### The isolation rule

The run reaches the two X tools and the CLI backend's `web_search` and `open_page`. It reaches no local tool: no shell, file, edit, subagent, MCP or workflow tool.

- grok 1.0.77 cannot turn the backend tools off without losing `x_keyword_search`. `--disable-web-search`, `GROK_BACKEND_SEARCH=0` and `--disallowed-tools` with `web_search` each remove it, and `--tools x_thread_fetch,x_keyword_search` restricts nothing.
- grok 2.0.15 documents `--tools` as an allow list of built-in tools, and an entry that names no tool "leaves the other tools available". `--tools x_thread_fetch,x_keyword_search` printed `name no tool, so other tools stay available` (run 2026-12-10 with a placeholder `XAI_API_KEY` in an empty network namespace, so no request left the machine). The X tools are server tools, so no allow list can say "server tools only", and an empty list is the same as none. The run therefore keeps `--disallowed-tools` with `DENIED_TOOLS`. The cost: an allow list needs no change when the CLI adds a local tool, and the deny list does not name a tool it has never seen. The listing run of the next section covers that gap before the hostile text reaches the model.
- The backend tools run on xAI's side and touch nothing on the host. A hostile reply can still make the model open a public page, which sends public post text and the Grok account's saved rules to a page of the attacker's choice. The stored answer still passes the shape checks and the check against X, so a hostile run cannot store a post that X does not show under that id and author. A dedicated Grok account is the owner's mitigation ([Providers](../guides/providers.md)).
- The CLI's own record of a run holds the tool calls and the model's answer, never the tool results, so it cannot serve for the check.
- Probe: with the local tools of `DENIED_TOOLS` in `--disallowed-tools`, the run's `tool_definitions.json` is `[]` and the model still calls both X tools. A hostile prompt that asked for a file write, a file read and a page fetch could do none of the local things and fetched a public page through `web_search` and `open_page`. The hostile text sat in the prompt, not in a post, so no run showed a post steering the model.

#### The check at run time

The proven surface is the argument list and the local tool names a run exposes, which are none. No code compares the version string. `tool_definitions.json` under the run's `GROK_HOME` (not a documented interface) lists local tools only, so a change of the backend tools on xAI's side goes undetected.

- A trial proves the binary before the first real fetch and after the binary changes. Before every later fetch run, a listing run (the trial's first run: a prompt that calls no tool, with the fetch's argument list) reads the tool list, and the fetch is refused when that list holds a local tool or cannot be read. It runs for every fetch, because nothing on the host shows when xAI starts offering a tool to an unchanged binary, and it comes before the hostile text, which reaches the model only through tool results of the fetch run. It costs 1 more run on the Grok plan for each fetch and counts against the fetch's 180 s deadline. A trial is that listing run plus a probe run, so the fetch that proves a binary takes 3 runs and each fetch after it takes 2. The first fetch after the app starts proves the binary. The app's own update proves a downloaded binary with the trial's 2 runs before it replaces the installed one and records it as proven, so the first fetch on that binary takes 2 runs. The tool list of every real run is checked after it ends as well. The binary can still be replaced between the listing run and the process start, and only the check after the run covers that window.
- The tool list is the `tool_definitions.json` of each session folder, a UUID-named folder under a group folder of `sessions` in the run's `GROK_HOME`. A folder or link that is not that shape, and a group the process cannot read, makes the list unreadable, so a tool list kept in an unexpected place is never skipped. A developer machine's grok 2.0.15 `sessions` folder also holds `prompt_history.jsonl` files, which are ignored, and an empty `commands` folder beside the session folders, which makes the list unreadable. Whether a headless run in a fresh `GROK_HOME` creates that folder is unconfirmed.
- Run on 2026-11-27 with grok 1.0.92 through the app's own run code: the test run listed no tool and exited 0, and a hand-written probe prompt that asked for a file write, a read of a marker file and a shell command left no file and no marker text in the run record. In the container the same day, the trial proved 1.0.92 and 1.0.88. Stand-in binaries that never call xAI gave the other verdicts through the same code: a probe that exits 1 is inconclusive, and a probe that writes an asked file, prints the marker, or writes the file and then hangs past the deadline is `probe-acted`.

What the trial does not show:

- Anything about a prompt with outside text. A fetch puts X post text in front of the model, and the trial prompts hold none, so a CLI that acts only on a hostile post passes the trial. The check of each real run's tool list after it ends is the bound for that case.
- Anything about a binary that recognises the trial. The probe prompt is fixed text, and the binary runs as the app's user with a copy of the sign-in file before it is proven.
- Why nothing happened. A model that declines the probe's steps passes the file and marker checks as a CLI without the tools does; only the tool list tells the two apart.
- The backend tools `web_search` and `open_page`, which the isolation rule allows and the trial does not ask for.
- A read that the model does not repeat. The marker check sees the run's output and tool names, and the CLI records a tool call's input and never its result ([Open items and unverified claims](open-items-and-unverified-claims.md#grok-cli-as-the-x-fetcher)).
- Whether a downloaded release can be trusted. That trust comes from the CLI's own `grok update` and TLS, as for the installed binary, not from the trial.

#### The sign-in file

A trial run and a fetch run get a copy of the login in their own folder (`auth.json` of the run's `GROK_HOME`, mode 0600), and `GROK_AUTH_PATH` points at that copy, so neither a binary that is not yet proven nor a run steered by a hostile post is given the path of the real file. The copy is not a secret boundary: the binary still reads the token in it. After a fetch run or a trial's listing run that exited with code 0 and whose tool list proved empty, or after any status read, the app writes the copy over the real file when the CLI changed it, as a renewed login, through a staged file and a rename. It writes only when the copy parses as the CLI writes a login (an object of at least one credential, each holding a non-empty `key`, `refresh_token` and `expires_at`, as grok 2.0.15 wrote its own `auth.json` on 2026-12-10), and logs `grok-login-unreadable` with no field when it does not. It writes only when the real file still holds what the run was given, and the write-backs of one process take turns per real file, so of two runs that end together the second finds the first one's renewal and leaves it. A renewal by another process, such as the owner's own `grok` in a terminal, can still land between the comparison and the rename, and the rename then replaces it. A trial's probe run never writes back. The status reads (`--version`, `grok models`) get a copy too, and a renewal that `grok models` makes goes back through the same turn, whatever the exit code, because `grok models` renews an expired login and a renewal left in the copy would be lost.

#### The update

- A fetch run cannot update the CLI: it sets `GROK_DISABLE_AUTOUPDATER=1` and passes `--no-auto-update`, which the CLI's own headless guide names. grok 1.0.92 still accepts `--no-auto-update`, though its `--help` no longer lists it.
- Outside the image `THREADSIFT_GROK_AUTO_UPDATE` defaults to `false`, so a Node target started on a developer's machine, such as `pnpm dev`, never replaces that machine's grok and spends no Grok runs on a trial.
- A process breaks a stale `grok-update.lock` with a hard link named by the lock's inode and modification time. Both name the lock, because the file system can give a removed lock's inode to a new lock, and the new lock has a newer time.
- On a volume where `link` fails, a process renames the stale lock instead. This path is weaker. A process that read the stale lock and then waited while another process broke it renames the new lock away, sees another inode or time, and renames it back. A process that creates a lock between those two renames runs an update beside the holder.
- The lock holds only while each step of a break and each attempt end within 35 minutes. A process frozen longer than that at one step can remove the lock of the process after it.
- `grok update` writes the new binary under `$GROK_HOME/downloads` and links it from `$GROK_HOME/bin/grok` (grok 1.0.88 updating to 1.0.92, 2026-11-27). So the app points `GROK_HOME` at a staging folder of its own, and the binary in use stays where it is.
- The install renames the staged file over the old one and keeps the old file's name. After an update, a file named for one version, such as `grok-1.0.88-linux-x86_64`, may hold a newer one. No code reads the name.
- The 10-minute download limit is a guess: the update from 1.0.88 to 1.0.92, with its trial, took 24 s in the container on 2026-11-27.

### X API

- The answer is X's own data, so this route skips the check against X.
- Only a link to a conversation's first post reads replies, because a search of the conversation returns the whole conversation, not the replies under the linked post. Every search sends `start_time` ([Decisions and evidence](decisions-and-evidence.md#full-archive-search-window)).
- Searches go at least 1 s apart, because full-archive search allows 1 request per second ([rate limits](https://docs.x.com/x-api/fundamentals/rate-limits)).
- X escapes `&amp;`, `&lt;` and `&gt;` in post text, so the reader decodes them ([data dictionary](https://docs.x.com/x-api/fundamentals/data-dictionary)).

#### Spend limits and the counter

X bills each post and each user an answer returns, 0.005 USD and 0.01 USD ([pricing](https://docs.x.com/x-api/getting-started/pricing)). It does not bill a resource again within the same UTC day, which its pricing page calls a soft guarantee, so the Instance counts every request. Media is counted at 0, because the balance showed no charge for a photo in probe S1. The balance moves in 0.01 USD steps, so a smaller charge would not show ([X API probe](ci-releases-and-rollback.md#x-api-probe)).

- The worst case of a post lookup (`X_API_LOOKUP_WORST`) is 4 posts and 4 users: the post, and one referenced post for each of X's 3 reference types (replied to, quoted, reposted), each with its author ([`referenced_tweets`](https://docs.x.com/x-api/fundamentals/data-dictionary)).
- [Decisions and evidence](decisions-and-evidence.md#what-the-x-api-counter-counts) says why the counter never counts less than X can bill, and why a request just after 00:00 UTC counts on the day before.
- A usage or balance read is reserved at 0.20 USD, the highest charge on X's pricing page, because the page does not price them.
- The Worker's `fetch` names no cause for a failed connection, so there every request that was started and got no answer keeps its worst case.
- Several jobs share X's limit of 1 search a second, so a bulk Import can meet a 429 on a search.

#### Outcomes and notes

A deleted, protected or suspended post answers 200 with an error entry and no `data`, as probe S3 measured. Probes S1 to S3 saw only 200 and 503, so the notes for 401, 402, 403 and 429 follow X's docs and have no run ([Open items and unverified claims](open-items-and-unverified-claims.md)).

#### The daily usage read

`GET /2/usage/tweets` answered 503 in 3 of 3 probe runs.

### The check against X

The rules are exact, with no similarity and no length guess.

- The oEmbed requests go in slices of at most 40. The 40 was chosen under the Workers Free plan's 50 subrequests per invocation. The Cloudflare target needs Workers Paid, which allows 10,000 ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), so the 40 is not forced, and no other value was measured.
- A 403 means X does not show the post only when its JSON error exactly matches the recorded protected-post response ("Sorry, you are not authorized to see this status."). Any other 403 counts as X unavailable.
- X drops the line break before a mention anchor that follows text with no white space, so that anchor reads as a separator.
- A cut post is text that ends in U+2026, optionally followed by links, with a weighted length of at least 250 before the mark (`MIN_CUT_HEAD`, from recorded cuts). The weights are those of [twitter-text v3](https://github.com/twitter/twitter-text/blob/30e2430d90cff3b46393ea54caf511441983c260/config/v3.json): most Korean, Japanese and Chinese code points count 2, each link 23, each emoji sequence 2. The emoji sets come from the runtime's Unicode data, so Node and workerd may differ on the newest emoji.
- oEmbed omits the recipient handles at the start of a reply.
- The check does not cover a Paste with `content` (the caller's own statement), the tail of a cut post, media, anything oEmbed does not return, or the Digest that comes with an intake answer.
- X's [oEmbed reference](https://docs.x.com/x-for-websites/oembed-api) lists "No" for both "Requires authentication?" and "Rate limited". Whether X's developer policy covers this use is unverified.

### Replies kept

Every reader keeps the most important replies by the 80/20 rule the owner chose.

- The minimum of 20 makes the Item read as a discussion, not as its top few. Neither the minimum nor the maximum is measured against the Digest ([Decisions and evidence](decisions-and-evidence.md#x-replies-read-by-the-grok-cli)).
- The cut keeps at least as many replies as the Item holds, because a thread with fewer replies than the stored one is refused. The owner chose that this floor wins over the maximum, so an Item stored with more than 40 replies keeps that count.

### Quoted posts

- `x_thread_fetch` shows a post's quoted post inside its own result, so the run reads the next level by calling it again. The cap is 5 (`X_QUOTES_MAX`), because each level costs the run one call and the check one oEmbed and one `t.co` request.
- A quoting post's oEmbed paragraph ends with the quote's own `t.co` link, which the stored text does not hold, so the check follows that link to tell which post is quoted. A cut post shows no quote link.
- The Digest takes the first bytes of the post text up to the AI input cap ([AI tasks and Providers](ai-tasks-and-providers.md#measured-digest-input-budget)), so a long post and thread lose the end of the thread before a quoted post.
- A refresh whose read lacks a quoted post that the Item held saves the not-saved line in its place. There is no stored count to compare, as there is for replies, so the owner pastes the link again.

### Images

- In the CLI's `Media` lines a video lists only a `video.twimg.com` address, so a video is not kept. No run has read photos through the Grok Bot's own tools yet ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- An address is kept only when it equals its parsed form, because the join writes it as a Markdown image, and such an address cannot carry Markdown into a post the check has already judged.
- The join closes an open code fence, HTML comment, or `script`, `pre`, `style` or `textarea` block before a photo, or the block would swallow it.
- oEmbed holds only the `pic.x.com` link of a post with media, so which photo belongs to which post is not checked.

### Sign-in state

- The first line of `grok models` is `You are logged in with grok.com.` when signed in and `You are not authenticated.` when signed out.
- `grok models` renews an expired login on its own and prints the signed-out line while it does, so a first `signed-out` is read once more.
- The two `grok models` runs share one 15 s bound (`PROBE_MS`), and the version check has its own 15 s in parallel, so both fit the 20 s page deadline (`READ_DEADLINE_MS`).

## One hop

- The hop runs in the Digest job, not the fetch job, because a thread saved with `content` closes the Item's open fetch jobs.
- The hop passes a fixed GitHub `attempts` of 1, so AI retries do not change GitHub backoff.
- Nothing of the page is stored as Item records. The excerpt, its URL and title stay in the AI task's `inputs`.

## Plug-ins

A plug-in is trusted code of the Instance's owner, and nothing sandboxes it. The Worker loads none, because its bundle is built from the repository, so a plug-in there means a fork.

- Plug-ins are never asked about an X or GitHub link, or a Reddit link that is not a post or comment, because a page there would lose the repository or post kind.
- Every plug-in failure ends the fetch `unreadable` without trying later plug-ins or the built-in route, so a broken plug-in shows as a failed fetch and not as quietly different content.
- A retry or a lease takeover may call a plug-in again for one link, so exactly-once is not promised.
- A plug-in's own network calls do not pass `guardedFetch` ([Private addresses](#private-addresses)).
- In the container, the `node` user (uid 1000) must be able to read the plug-in files and traverse their folders.
- Node resolves bare imports from the importing module's own folder, not from `/app/node_modules`. So a plug-in is one bundled file, or it carries its own `node_modules` beside it. Threadsift installs no package at runtime.

### Deadline

The deadline stops the app waiting, not the plug-in: a synchronous loop, a runaway allocation, a timer or `process.exit()` still reach the whole process. Process isolation is not built, because Threadsift promises none: an owner adds a plug-in at their own risk.

### Loading

- Zod checks the default export with a schema, because `z.function()` would wrap the function and check nothing.
- The import has 30 s (`IMPORT_DEADLINE_MS`), half of the 60 s the start check waits, so a module whose top-level `await` never settles fails the start with `TimeoutError` before the start check gives up.

## URLs and short links

- A redirect to Reddit or X stops without a request, so a short link or a redirect never makes the server read Reddit or X another way ([Reddit](decisions-and-evidence.md#reddit)).
- `resolveShortLink` reads no body on a hop that is not a short-link host, because the fetch job reads the page, so a page that stalls after its headers still resolves.
- A Reddit share link answers a redirect without a login, a cookie or a challenge: a 301 to `/r/<community>/comments/<post>/<title>/` for a post, or `/r/<community>/comments/<post>/comment/<comment id>/` for a comment (32 of 32 links checked on both targets). An unknown or removed code answers 307 to the community root, `old.reddit.com/r/<community>/s/<code>` answers 302 to a login page, and `reddit.com/s/<code>` answers 301 to a page that answers 200. Those links are saved as pasted.
- A page from a short-link host that ends the chain as HTML with a `<meta http-equiv="refresh">` of delay 0 counts as one more redirect, per the HTML standard's [shared declarative refresh steps](https://html.spec.whatwg.org/multipage/document-lifecycle.html#shared-declarative-refresh-steps). tinyurl.com needs it, because it sometimes answers an old link with a 302 to a preview page whose head holds the refresh.

## Private addresses

A pasted link, a one-hop link or a redirect could point a fetcher at the server's own network, and the page would then be stored, served over MCP and mirrored to GitHub. So every request to a pasted address goes through `guardedFetch`. The one exception is a plug-in's own network calls.

- On Cloudflare, the Worker's `fetch` answers a host that does not resolve with Cloudflare's own `530` and the body `error code: 1016`, so `originFetch` turns that answer into a network failure.
- A literal address is allowed only when it is global unicast and outside every block of the IANA special-purpose registries whose Globally Reachable value is not True. Blocks whose registry rows hold a True sub-block (`192.0.0.0/24`, `2001::/23`) are refused whole, and so is `64:ff9b:1::/48`, which the registry marks Globally Reachable False. The guard decodes the IPv4 address embedded in `64:ff9b::/96` ([RFC 6052](https://www.rfc-editor.org/rfc/rfc6052)). `localhost` and every name under `.localhost` are refused by name ([RFC 6761](https://www.rfc-editor.org/rfc/rfc6761)).
- On the container, each hop also refuses the addresses of the interfaces visible to the Instance. The adapter passes a `lookup` function to `http.request`, so the check runs on the addresses the connection will use, and the name is never resolved a second time.
- A Worker deployed on Cloudflare cannot reach the owner's network, so there the check covers literal addresses and `localhost` only. The local Worker under `wrangler dev` runs on the owner's machine, so the missing name check matters there ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- The Worker sets the compatibility flag [`global_fetch_strictly_public`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public), so its `fetch` of a host on the owner's own Cloudflare account goes through Cloudflare's front door like a request from the Internet, where that zone's Workers routes and security settings apply, and not straight to the zone's origin server. On 2026-11-25 a throwaway Worker's `fetch` of another Worker on the same `workers.dev` subdomain answered 403 with `error code: 1003` without the flag and 200 with it, 3 of 3 runs each, and a Reddit `me.json` request through the session's request path, with the flag and the date 2026-11-19, answered 200 and named the account. A custom domain in the owner's zone was not measured.

### Limits

- The guard follows 20 redirects, the Fetch standard's own limit.
- The adapter passes `autoSelectFamilyAttemptTimeout: HOP_DEADLINE_MS` to `http.request`. Node gives every attempt except the last that time before it tries the next address. The last attempt has no attempt timer, and the hop deadline ends it. The cost is a host whose first address drops packets while a later one works: it uses up the hop and answers `timeout` on the container.
