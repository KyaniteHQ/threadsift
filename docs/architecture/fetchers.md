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

When the Item already has a thread header, the Instance refuses a page, because a page holds fewer comments than the saved `.json` and would drop them at the next Digest.

- An X or GitHub link, a short link, a Reddit share link, a Reddit link that is not a post or comment, and a refused link never take a page, because the Item's identity is the address such a link leads to and a page save resolves nothing.
- A `page` over 1,000,000 bytes is refused, because of the same D1 row limit as [Large text](database-and-search.md#large-text).
- A page save closes the Item's open `fetch` and `x_verify` jobs in the same batch, so a fetch that was running cannot overwrite the page.

## X

### X API

- The answer is X's own data, so this route skips the check against X.
- Only a link to a conversation's first post reads replies, because a search of the conversation returns the whole conversation, not the replies under the linked post. Every search sends `start_time` ([Decisions and evidence](decisions-and-evidence.md#full-archive-search-window)).
- A small conversation (its first post reports at most 100 replies) is read in one search page of its newest posts, and a second page when X holds more and fewer than 40 replies of other people are in. A larger one is read as the author's own posts (`from:<handle>`), then as the replies of other people with at least 100, 10 and 1 likes (`-from:<handle> min_likes:N`), each asked once, until 40 are held. Only a reply of another person counts toward the 40, because the author's own posts are replies too, and a thread of 40 posts or an author who answered 40 people would otherwise stop the read with no reply from anyone else (owner decision, 2026-12-16). At its worst a page of 100 replies bills 1.5 USD (100 posts and 100 users) and the author's page 0.5 USD, so the default per-Item limit of 1.0 USD, which the planner reserves against, shortens each page of replies to 66 posts and a page of the author's to 100 only while 0.5 USD is left. Because the count of the 40 no longer includes the author's posts, a conversation whose author wrote 40 or more posts now runs the rungs too, and its worst case is the author's page plus the rungs it needs, still held to the limits.
- A search page is as large as the money left allows (10 posts is the least X takes). When the limits cut a page and X reports more behind it, a read that would otherwise end holding fewer than 40 replies of other people, or an author's thread cut at its end, counts as stopped by the limit.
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

#### A read that stops early

A read stops before it is complete when a request after the post's own lookup fails (X's rate limit, the account out of credits, a refused or rejected request, 5xx, an answer that does not parse) and when the per-Item limit or the day's limit leaves no room for the next page. It stores what the cut keeps of what it read ([Replies kept](#replies-kept)), and a read that is not a refresh settles `ok` with its X note set to one of `api-replies-rate-limited`, `api-replies-out-of-credits`, `api-replies-refused`, `api-replies-unanswered` and `api-replies-over-limit` (the existing `xNote` column, which has no CHECK constraint, so no migration). These notes are fetch retry notes like `x-unconfirmed`: the Item shows ready with the retry "paste", and the Reader's Try again reads it again, the only way a stopped read is repeated. When a Digest also failed, the Item's `retry` stays "digest", and the Reader shows the fetch Try again beside the Digest's own action. The Instance does not retry a stopped read by itself: a search that failed after the post's lookup and earlier searches were paid would send them again, so an automatic retry would pay twice, and the retry the Instance does make (`waiting`, `x-api-rate`, up to `MAX_ATTEMPTS`) covers only a rate-limited lookup of the post itself. A refresh that stores fewer comments than the Item holds, or fewer replies of other people than it holds, never replaces the stored thread (`fewerXRepliesThanStored`): it ends `unreadable`, a stopped one with its stopped note and Try again, a completed one with `x-fewer-replies`. The Reader says that the earlier copy was kept when a stopped refresh ends this way, and that the post was saved when a stopped read is stored. The Kept strip's total is the larger of the count X reports and the number saved, so it does not show a stopped read's saved count as the whole. The Daily check asks X about the posts the Item stores, so it neither reads a post the stopped read never took nor treats the missing ones as gone.

#### The daily usage read

`GET /2/usage/tweets` answered 503 in 3 of 3 probe runs.

### The check against X

The rules are exact, with no similarity and no length guess.

- The oEmbed requests go in slices of at most 40. The 40 was chosen under the Workers Free plan's 50 subrequests per invocation. The Cloudflare target needs Workers Paid, which allows 10,000 by default ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), and `limits.subrequests` in the Wrangler configuration raises it, so the 40 is not forced, and no other value was measured.
- A 403 means X does not show the post only when its JSON error exactly matches the recorded protected-post response ("Sorry, you are not authorized to see this status."). Any other 403 counts as X unavailable.
- X drops the line break before a mention anchor that follows text with no white space, so that anchor reads as a separator.
- A cut post is text that ends in U+2026, optionally followed by links, with a weighted length of at least 250 before the mark (`MIN_CUT_HEAD`, from recorded cuts). The weights are those of [twitter-text v3](https://github.com/twitter/twitter-text/blob/30e2430d90cff3b46393ea54caf511441983c260/config/v3.json): most Korean, Japanese and Chinese code points count 2, each link 23, each emoji sequence 2. The emoji sets come from the runtime's Unicode data, so Node and workerd may differ on the newest emoji.
- oEmbed omits the recipient handles at the start of a reply.
- The check does not cover a Paste with `content` (the caller's own statement), the tail of a cut post, media, anything oEmbed does not return, or the Digest that comes with an intake answer.
- X's [oEmbed reference](https://docs.x.com/x-for-websites/oembed-api) lists "No" for both "Requires authentication?" and "Rate limited". Whether X's developer policy covers this use is unverified.

### Replies kept

Every reader keeps the replies that the 80% likes rule selects (`X_REPLIES_LIKES_PERCENT`), then raises the count to `X_REPLIES_MIN`.

- The minimum of 20 makes the Item read as a discussion, not as its top few. Neither the minimum nor the maximum is measured against the Digest ([Decisions and evidence](decisions-and-evidence.md#x-replies-kept)).
- The cut keeps at least as many comments as the Item holds, and at least as many replies of other people as the Item holds, because a thread with fewer of either than the stored one is refused. The owner chose that this floor wins over the maximum, so an Item stored with more than 40 replies of other people keeps that count. Counting the replies of other people apart is what keeps a refresh from trading 40 of them for 20 and the author's answers to those 20, which would pass a floor that counts every comment. Each side is told apart by its own author: each saved reply keeps the decision made when it was stored (`thread_comments.by_author`), and the read's replies are told apart by the author of the read, so an author who changed their handle between two reads does not turn the saved answers into replies of other people.
- Only a reply of another person is ranked, and only those count toward the minimum and the maximum, as they count toward the 40 that the X API read asks for (owner decision, 2026-12-16). The author's own posts stay apart: the unbroken run of posts that continues the first post is the Author thread and is always kept, and any other post of the author is kept only with the reply it answers when that reply is kept. An author who answered 40 people with more likes than anyone else's reply therefore keeps those answers under the replies they answer, and the cut still keeps the other people's replies it ranks first. A stopped read and a complete one use the same cut.
- Every reply that the Paste's Digest names (a caller's `keptComments`) is kept with the reply it answers, whatever its rank. The Digest that counts is the one that waits when the read publishes: a caller who pastes the link again with another Digest while a read runs replaces it, and when the supplied Digest changed since the cut, the publication is refused and the cut is made again from the posts the read took, with no new request to X. A refresh that no caller gave a Digest ranks as usual.
- The stored reply count is the one X reports. The Kept strip's total and the Context stub that ends the replies are defined on that count, so the join of the Author thread and the cut of replies leave it alone. The join counts the follow-ups it moved into the post text (`authorParts`), and each reply that the cut or the check of the posts drops is added to `leftOut` on the thread value, which the Grok Bot's answer keeps in `x_verifications` until the check ends. The stub stands when `leftOut` is above 0, when the count is above the stored replies plus the follow-ups, or when the post reports no count and a reply is stored.
- The Grok Bot's answer is stored as one value, so it must fit `MAX_ROW_BYTES` once selected (`storedXThread`). The X API read does not store the thread as one value: it joins the posts itself and writes the comments in arrays of rows, each row at most `MAX_ROW_BYTES`, so a thread of selected comments longer than that, such as 64 comments of 24,000 bytes each, is stored whole with its first post.

### Quoted posts

- The cap is 5 (`X_QUOTES_MAX`), because each level costs the check against X one oEmbed and one `t.co` request, and each level past the first costs the X API reader one more lookup.
- A quoting post's oEmbed paragraph ends with the quote's own `t.co` link, which the stored text does not hold, so the check follows that link to tell which post is quoted. A cut post shows no quote link.
- The Digest takes the first bytes of the post text up to the AI input cap ([AI tasks and Providers](ai-tasks-and-providers.md#measured-digest-input-budget)), so a long post and thread lose the end of the thread before a quoted post.
- A refresh whose read lacks a quoted post that the Item held saves the not-saved line in its place. There is no stored count to compare, as there is for replies, so the owner pastes the link again.

### Images

- No run has read photos through the Grok Bot's own tools yet ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- An address is kept only when it equals its parsed form, because the join writes it as a Markdown image, and such an address cannot carry Markdown into a post the check has already judged.
- The join closes an open code fence, HTML comment, or `script`, `pre`, `style` or `textarea` block before a photo, or the block would swallow it.
- oEmbed holds only the `pic.x.com` link of a post with media, so which photo belongs to which post is not checked.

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

The deadline stops the app waiting, not the plug-in. A synchronous loop, a runaway allocation, a timer or `process.exit()` still reach the whole process. Process isolation is not built, because Threadsift promises none. An owner adds a plug-in at their own risk.

### Loading

- Zod checks the default export with a schema, because `z.function()` would wrap the function and check nothing.
- The import has 30 s (`IMPORT_DEADLINE_MS`), half of the 60 s the start check waits, so a module whose top-level `await` never settles fails the start with `TimeoutError` before the start check gives up.

## URLs and short links

- A redirect to Reddit or X stops without a request, so a short link or a redirect never makes the Instance read Reddit or X another way ([Reddit](decisions-and-evidence.md#reddit)).
- `resolveShortLink` reads no body on a hop that is not a short-link host, because the fetch job reads the page, so a page that stalls after its headers still resolves.
- A Reddit share link answers a redirect without a login, a cookie or a challenge: a 301 to `/r/<community>/comments/<post>/<title>/` for a post, or `/r/<community>/comments/<post>/comment/<comment id>/` for a comment (32 of 32 links checked on both targets). An unknown or removed code answers 307 to the community root, `old.reddit.com/r/<community>/s/<code>` answers 302 to a login page, and `reddit.com/s/<code>` answers 301 to a page that answers 200. Those links are saved as pasted, and a later Paste that resolves one gives its Item the address it reached ([Short-link aliases](data-model-outline.md#short-link-aliases)).
- A page from a short-link host that ends the chain as HTML with a `<meta http-equiv="refresh">` of delay 0 counts as one more redirect, per the HTML standard's [shared declarative refresh steps](https://html.spec.whatwg.org/multipage/document-lifecycle.html#shared-declarative-refresh-steps). tinyurl.com needs it, because it sometimes answers an old link with a 302 to a preview page whose head holds the refresh.

## Private addresses

A pasted link, a one-hop link or a redirect could point a fetcher at the Instance's own network, and the page would then be stored, served over MCP and mirrored to GitHub. So every request to a pasted address goes through `guardedFetch`. The one exception is a plug-in's own network calls.

- On Cloudflare, the Worker's `fetch` answers a host that does not resolve with Cloudflare's own `530` and the body `error code: 1016`, so `originFetch` turns that answer into a network failure.
- A literal address is allowed only when it is global unicast and outside every block of the IANA special-purpose registries whose Globally Reachable value is not True. Blocks whose registry rows hold a True sub-block (`192.0.0.0/24`, `2001::/23`) are refused whole, and so is `64:ff9b:1::/48`, which the registry marks Globally Reachable False. The guard decodes the IPv4 address embedded in `64:ff9b::/96` ([RFC 6052](https://www.rfc-editor.org/rfc/rfc6052)). `localhost` and every name under `.localhost` are refused by name ([RFC 6761](https://www.rfc-editor.org/rfc/rfc6761)).
- On the container, each hop also refuses the addresses of the interfaces visible to the Instance. The adapter passes a `lookup` function to `http.request`, so the check runs on the addresses the connection will use, and the name is never resolved a second time.
- A Worker deployed on Cloudflare cannot reach the owner's network, so there the check covers literal addresses and `localhost` only. The local Worker under `wrangler dev` runs on the owner's machine, so the missing name check matters there ([Open items and unverified claims](open-items-and-unverified-claims.md)).
- The Worker sets the compatibility flag [`global_fetch_strictly_public`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public), so its `fetch` of a host on the owner's own Cloudflare account goes through Cloudflare's public edge like a request from the Internet, where that zone's Workers routes and security settings apply, and not straight to the zone's origin server. On 2026-11-25 a throwaway Worker's `fetch` of another Worker on the same `workers.dev` subdomain answered 403 with `error code: 1003` without the flag and 200 with it, 3 of 3 runs each, and a Reddit `me.json` request through the session's request path, with the flag and the date 2026-11-19, answered 200 and named the account. A custom domain in the owner's zone was not measured.

### Limits

- The guard follows 20 redirects, the Fetch standard's own limit.
- The adapter passes `autoSelectFamilyAttemptTimeout: HOP_DEADLINE_MS` to `http.request`. Node gives every attempt except the last that time before it tries the next address. The last attempt has no attempt timer, and the hop deadline ends it. The cost is a host whose first address drops packets while a later one works. That host uses up the hop and answers `timeout` on the container.
