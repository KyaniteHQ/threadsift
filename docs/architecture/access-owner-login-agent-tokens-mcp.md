# Access: owner login, agent tokens, MCP

## Read-only demo

Turning demo mode on for a real library publishes it. Anonymous reads publish Notes, Highlights, failure reasons, saved addresses and Log entries, including vault file paths. Anonymous reads have no rate limit. On Cloudflare the operator pays for the D1 rows those reads consume.

Demo JSON reads send `Cache-Control: no-store`, so shared caches cannot reuse them after the Instance goes private.

A demo runs no jobs. The Items that the daily check of stored X posts queues for a refresh stay queued, and a Topic page it withdraws from stays without an overview.

## Setup

The setup code keeps a stranger from claiming a fresh public Instance.

- While no owner exists, `GET /api/session` answers the setup code's state in `code`. The field reveals only what the setup 503 already reveals.
- The web client reads `code` in a refusal and never guesses from the status.
- `GET /api/session` carries `Cache-Control: no-store`, so no cache gives the web app the `database` value of another database.

## Owner login and sessions

- The password minimum is 15 characters, because NIST SP 800-63B-4 sets 15 as the minimum for a password alone.
- The scrypt cost is one of OWASP's Password Storage settings. Node's default `maxmem` of 32 MiB rejects it (`ERR_CRYPTO_INVALID_SCRYPT_PARAMS`), so the app raises `maxmem`. OWASP's default N=2^17 needs 128 MiB, the whole memory of one Worker, so the app does not use it.
- The stored hash carries its cost parameters, so a later cost change still verifies old hashes.

Chromium keeps the `Secure` `__Host-` cookie over `http://127.0.0.1`, so the local suite runs the real cookie.

## Throttle

A wrong setup code, password, current password or reset code answers 403, never 401. RFC 9110 15.5.2 requires a `WWW-Authenticate` challenge in every 401, and a secret sent in the JSON body has no scheme to challenge with.

The lock is global, not per address, because behind a proxy the app has no address it can trust. [Security model](security-model.md) records what that lets a stranger do.

## Change and reset the password

- A wrong current password answers 403, never 401, because the web client treats a 401 as signed out.
- The reset code has no expiry. That departs on purpose from the OWASP Forgot Password Cheat Sheet's expiry advice. The code is an operator credential on the owner's own server, and its single use, its 32-character minimum and its removal after use make up for it.
- A reset clears the `login` throttle row, because that lock protected the old password.
- On Cloudflare, `wrangler secret put` deploys a secret at once and `wrangler secret delete` removes it. So a second `put` replaces the reset code, and a `delete` turns the reset off.

The password rules follow NIST SP 800-63B-4 3.1.1.2 and 3.2.2 as selected guidance. They are not full conformance, and its section 4 on recovery was not read.

## Route access

A route added later stays closed to everyone until its `access(...)` gate names its callers. The start-up check finds the gate by reading Hono's `app.routes`.

- A mounted app sets no `onError`, because Hono wraps its handlers and the check would then find no gate.
- An agent token gets 403 on every `owner` route, because Read state, Highlights, the Note, Settings, Export, Restore and the Proposal decisions are the owner's.
- `POST /api/settings/ai/models`, Verify and the Test calls of the Settings sections answer every outcome of the vendor inside HTTP 200, so a 401 from a Provider, the bot or Reddit never signs the owner out. A Restore hold still answers 503.

### Gate order

- Credentials come before the body cap, so a caller with no access and a large body gets 401, not 413.
- Hono's `csrf` check runs only for requests without an `Authorization` header, because a bearer token is no ambient credential that a foreign page could make the browser send.
- `describeDerivedRefusals` copies the `hono/csrf` rule (`CSRF_SAFE_METHODS`, `CSRF_FORM_TYPES`). A change of the pinned `hono` version must check those two lists against the new `hono/csrf`.

### Bearer challenges

- A `Basic` or empty `Authorization` header gets a plain `Bearer` challenge with no error code, because RFC 6750 3.1 gives a request that lacks authentication information no error code.
- A browser raises no sign-in prompt for a `Bearer` challenge. Chromium 156 raised a prompt for a `Basic` challenge and none for `Bearer`, by navigation and by `fetch()` (run on 2026-11-20). Firefox registers only `negotiate`, `basic`, `digest` and `ntlm`, so it raises none either (a reading of its source, not a run).

### Unrouted paths

A call with no credentials gets 401 for both an unknown path and a wrong method, because a caller who has signed in nothing must not learn which paths exist.

## The task callback credential

A task keeps its credential digest after it closes, so a late answer finds the task and gets 409, not 401.

## Agent tokens

A token is stored as a SHA-256 hash, not scrypt, because the token is high-entropy and a fast hash is enough.

A stored scope value that does not decode fails closed: each call that needs a scope answers 403, never 500.

## Daily budget

A short link whose alias ends at a Reddit share link counts as possibly new, whatever Item sits under the short link, because the next Paste resolves it again and can add an Item.

## Secrets at rest

- The Grok Bot webhook address goes only to the owner's session, because the bot's docs call the address partly secret.
- A Save without a key keeps the stored key only when the Provider and the address are unchanged, so a mistyped address never receives the old key.
- The Reddit session cookie never goes into a job row, a task input, an error or a log, and no redirect is followed with it.

## Request limits

The app caps request bodies itself on both targets, because Node has no cap of its own and Cloudflare's cap depends on the zone's plan (100 MB on Free and Pro). The app's cap on `/mcp` means the MCP SDK's 4 MiB default never applies.

## The share route

A write needs the owner's session cookie, `Sec-Fetch-Site: same-origin` and an `Origin` whose host equals the request's host.

- The session cookie is `SameSite=Lax`, so a cross-site `POST` carries no cookie. The two header checks stop a same-site page on another port, whose `POST` does carry it.
- The rule is Hono's `csrf()` default made stricter: Hono lets a request pass on either header, and this route needs both.
- The route compares the host of the `Origin`, not its scheme. The container sees plain HTTP behind the owner's TLS proxy while the browser's `Origin` says `https`, and `Sec-Fetch-Site: same-origin` already covers the scheme.
- The link reader strips trailing punctuation, so an address that ends in `)`, such as a Wikipedia title with a bracket, loses it. That is the accepted cost of the rule.
- The prefilled address carries at most 1,000 UTF-16 code units. The redirect then stays under Node's default header limit of 16 KiB even when every unit percent-encodes to 9 bytes, the worst case for a three-byte UTF-8 character.

## MCP

The MCP tools are not in OpenAPI. `/api/openapi.json` stays the REST contract, and an MCP client finds the tools with `tools/list`.

- The app builds a fresh `McpServer` for each request and keeps no session registry, because the SDK changelog for 2.3.0 records that one server shared by overlapping requests fails them.
- The SDK handler checks no token, no Host and no Origin, and it reads up to 4 MiB. So the app's own gate and body cap run in front of it.

### Gate

The MCP gate caches nothing, so a token that the owner revokes fails on the next request of a client that is still connected.

### Host and Origin

The SDK's validators match hostnames without a port, so the gate has its own Host and Origin rules.

A request without `Origin` passes, because CLI clients send none.

### Tools

`/mcp` has no rate limit of its own. Agent tokens take no part in the login throttle.
