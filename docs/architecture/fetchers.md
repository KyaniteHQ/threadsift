# Fetchers

## Private addresses

- Every request to a pasted or redirected address goes through `guardedFetch`, or the Instance could store and publish a page of its own network. Only a plug-in's own calls skip it.
- A deployed Worker checks literal addresses and `localhost` only, because it cannot see what a name resolves to. It cannot reach the owner's network either. `cf dev` runs on the owner's machine with the same gap, so paste no unknown link there.
- Keep the flag `global_fetch_strictly_public`, so a fetch of a host in the owner's own Cloudflare account passes that zone's security like any request from outside.

## Article

- Defuddle gets a `fetch` that refuses everything, because some of its extractors call the global `fetch` outside the guard.
- The Worker build points `turndown` and `domino` at their Node builds, or workerd returns raw HTML.
- An Instance renders no pages. A page that needs JavaScript or a sign-in comes through the Extension.
- A supplied page is refused when the Item already has a thread, and never taken for X, GitHub or a short link.

## URLs and short links

- A redirect to Reddit or X stops without a request there, because each has its own reader.
- A refresh through a Short-link alias fetches the alias's stored address, never the short link, because the short link may point elsewhere by now. An alias never moves one Item's content to another.

## Reddit

- Anonymous `.json` answers 403, and Reddit gives no new API keys. So the server asks reddit.com for a thread only with the session of the account the owner connected.
- A 403 means blocked, not signed out. One refused thread, or one 403 from `me.json`, does not expire the session.

## X API

- A stopped read is never retried by itself, or X bills it twice. A job whose earlier attempt failed after X counted a read of the Item, today or within the hour before midnight UTC, ends with the note `api-not-repeated`, and only the owner reads again.
- A refresh never replaces a thread with one that holds fewer replies.

### Spend limits and the counter

X bills each post (0.005 USD) and each user (0.01 USD) that an answer returns, and once more on another UTC day. X calls its own once-a-day rule a soft guarantee, so the Instance counts every request at its worst case. X does not price a balance read, so it counts at 0.20 USD, the highest price on X's list. [What the X API counter counts](decisions-and-evidence.md#what-the-x-api-counter-counts) says how a failed request counts.

Measured on 2026-11-26:

- The users and quoted posts in `includes` are billed.
- A lookup of a deleted, protected or suspended post answers 200 with an `errors` entry, never 404, and costs nothing. A protected and a suspended post look the same.
- The balance lags by up to 60 s and has 2 decimals, so a spend is exact only to 0.01 USD.

### Replies kept

Only replies by other people count toward `X_REPLIES_MIN` and `X_REPLIES_KEPT_MAX`. The Author thread is always kept (owner's decision). The stored reply count never falls below what the Item holds.

### The check against X

The check of a caller's X thread compares by exact rules, with no measure of similarity. It does not cover a Paste's own `content`, the tail of a post that X cut, or media.

## Plug-ins

A plug-in is the operator's own code and runs with no sandbox. Any failure ends the fetch as `unreadable`, with no fallback. The deadline ends only the wait, not the plug-in.
