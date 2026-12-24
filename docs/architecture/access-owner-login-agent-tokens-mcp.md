# Access: owner login, agent tokens, MCP

## Read-only demo

Turning demo mode on for a real library publishes it. Anonymous reads publish Notes, Highlights, failure reasons, saved addresses and Log entries, including vault file paths. Anonymous reads have no rate limit. On Cloudflare the operator pays for the D1 rows those reads consume.

Demo JSON reads send `Cache-Control: no-store`, so shared caches cannot reuse them after the Instance goes private.

A demo runs no jobs. The Items that the daily check of stored X posts queues for a refresh stay queued, and a Topic page it withdraws from stays without an overview.

## Setup

The setup code keeps a stranger from claiming a fresh public Instance.

- The `code` field of `GET /api/session` reveals only what the setup 503 already reveals.
- The web client reads `code` in a refusal and never guesses from the status.
- `GET /api/session` carries `Cache-Control: no-store`, so no cache gives the web app the `database` value of another database.

### Keeping the owner key

The 2026-12-10 setup check uses a fresh Node Instance and fresh profiles in headed browsers on KDE Wayland.

- Chromium 158.0.8127.107 opens its **Save password?** prompt automatically after **Continue** on the setup reveal. The prompt fills in the username `Threadsift` and the owner key. **Continue** and **Activate key** stay blocked until the owner ticks **This key is saved**, so the prompt opens only after the owner has had the time to copy the key or save it by hand.
- Firefox 161.0.1, with `signon.rememberSignons` set to `true`, shows no save prompt or key icon after a trusted click on **Continue**. In Firefox, use **Copy** before **Continue** to keep the owner key. The reveal tells every owner to save the key in a password manager.

## Owner login and sessions

Node and Workers compare SHA-256 digests in constant time. The `tso_` prefix keeps owner keys distinct from agent tokens.

Threadsift departs from three requirements of NIST SP 800-63B-4:

- **§3.2.2.** Failed attempts have no limit. Anyone who can reach a public Instance could otherwise lock out its owner. Each key is generated at random. Generate the operator codes at random too, since the Instance can check their length only. [Rate limiting](https://pages.nist.gov/800-63-4/sp800-63b.html#throttle).
- **§3.1.1.2.** NIST treats a verifier-assigned credential as a password and calls for a salted, costly verifier. A 256-bit random key makes exhaustive guessing infeasible. Plain SHA-256 avoids the memory and CPU cost of a slow verifier on every anonymous request. [The Worker scrypt measurement](decisions-and-evidence.md#cpu-cost-of-a-slow-sign-in-verifier) records the cost. [Password verifiers](https://pages.nist.gov/800-63-4/sp800-63b.html#passwordver), [OWASP session token storage](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- **Account recovery.** NIST says "An account recovery event always causes one or more notifications to be sent to the subscriber". A reset sends none, because the Instance stores no address. Activating a reset signs out every other browser, and an owner who did not reset sees that. [Account recovery](https://pages.nist.gov/800-63-4/sp800-63b.html#recovery).

Sessions expire 30 days after sign-in, following NIST's AAL1 recommendation for the overall reauthentication timeout. The Instance fixes the expiry at sign-in and never renews it. Chromium keeps the `Secure` `__Host-` cookie over `http://127.0.0.1`, so the local suite runs the real cookie. [NIST AAL1 reauthentication](https://pages.nist.gov/800-63-4/sp800-63b.html#aal1reauth).

The signed-in answer of `GET /api/session` carries `signIn`, a digest of the session id under a prefix of its own (`signInOf`). A page can hold it and send it back to say under which sign-in the owner pressed a button. It is neither the cookie nor the digest that the database stores, so it signs nobody in.

A wrong key or code answers 403. RFC 9110 §15.5.2 requires a `WWW-Authenticate` challenge in every 401, and a secret sent in JSON has no scheme to challenge with. For a wrong current key, 403 also keeps the browser signed in. [RFC 9110 §15.5.2](https://www.rfc-editor.org/rfc/rfc9110.html#name-401-unauthorized).

## Change and reset the owner key

Setup, reset and Settings issue a pending key, and an interrupted issuance can be repeated with the original proof. Each flow has one pending slot. The slots are local access state and stay outside Exports. Setup and reset bind the pending key to the code that proved the call, and Settings binds it to the session that requests the key. Activating a change clears its own slot so the operator's pending reset remains usable. Activating setup or reset clears every pending slot.

A reset spends its code at activation. A retry with the active key signs the browser in and preserves other sessions. The owner can therefore repeat activation if its response is lost.

- A lost activation answer leaves the browser on a session the activation ended: its next request answers 401, the old key answers 403 and the new key signs in (checked on 2026-12-24 against the Instance of the test suite). While the owner has ticked **This key is saved** and an activation is sending, waiting or unconfirmed, the web app answers such a 401 by sending the activation once more. Every 401 shares one recovery, the retry included. A 401 that comes while the activation is still sending joins that send, and the recovery sends once more only when that attempt ends unconfirmed and, at that moment, the same activation is held, the tick is set, no sign-out has begun and no other tab of this browser has signed out. A 401 that comes during the retry waits for the same recovery and never causes a third send. Every outcome of that send except a success leaves the page to the session check, also a send that gets no answer. The check shows the sign-in page, but when it cannot reach the Instance the page keeps the library it shows ([`web/src/session-state.ts`](../../web/src/session-state.ts)). A send that succeeds keeps the tab signed in with the session it brings. A 401 shows the sign-in page at once when the activation has not started, when the owner has taken the tick away, and after an explicit sign-out has begun. The web app reads the library entry of `localStorage` before each send, and a null database in it means another tab signed out, so a notification that has not arrived yet cannot send the key again. A recovery runs once for each press of the owner: when it ends without success, a later 401 starts none until the owner presses **Activate key** again, and a recovery that stopped before its retry is not counted (below). A recovery that succeeded sends nothing more. A sign-out of this tab that stopped a recovery before its retry and then fails allows that recovery again at the next 401; a recovery that used its retry stays spent until the owner presses **Activate key**, also after a failed sign-out. Two limits are accepted: a sign-out of every browser made on another device is not seen, and a send that is already on its way when a sign-out begins is not called back.

- Activating a reset replaces every session. Revoking agent tokens is optional because programs may need to keep running during recovery.
- The `resetWay` field of the signed-out `GET /api/session` answer tells a stranger only the install target and whether the log reset is on, and a `workers.dev` address already shows the target.
- The configured reset code is an operator credential with no expiry. OWASP advises expiring reset codes. Generate this one at random, use it once, and remove it from the Instance's configuration. [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html#user-resets-password).
- On Cloudflare, `wrangler secret put` deploys a secret at once and `wrangler secret delete` removes it. A second `put` replaces the reset code. [Wrangler secrets](https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret).
- On 2026-12-10, on a scratch Worker, the first reset call after `wrangler secret put` returned still got the old answer in 3 of 3 runs, and the next call 0.5 s later got 200, at 1.6 to 2.1 s after the put. A save in the Cloudflare dashboard reached the Worker 7.7 s after the click on the deploy button. The reset screen therefore repeats the call for up to 30 s while the Instance answers `reset-missing` or `wrong-reset-code`. A new secret also reaches the copies of the Worker one after another, and activation checks the configured code again, so a request can reach a copy that does not have the secret yet. On 2026-12-10, on the same scratch Worker, three runs measured activations refused with `owner-key-changed` after the first 200 reset. In 6 API cycles, 2 were refused (4 refusals over about 2 s in one cycle, 1 in another) and 4 were accepted at once. In 6 more API cycles, 4 were refused once before 204. In 6 browser cycles that clicked Activate as soon as the key showed, 2 needed the repeat (refused 2 and 3 times) and signed in 6.4 s and 7.5 s after the click, and 4 signed in at once. So a refusal can last about 7.5 s or more, and the 30 s wait is not a measured upper bound. The dashboard shows Compute, Workers & Pages, the Worker's Settings, the section "Runtime variables and secrets", the button "Add variable", a dialog with the fields Key and Value, a Secret checkbox and the button "Add 1 variable and deploy". Cloudflare's own page names them differently.

### Reset code in the container's log

`THREADSIFT_RESET_CODE_IN_LOG=true` (default off) adds the log reset to the container. Only the container's composition passes the log codes to the routes, so the Worker has no log recovery at all.

- **The code.** The Instance keeps its digest in process memory only, so a restart drops every open code and no migration is needed. The 15 minutes that a code can start a reset lie between NIST's 10 minutes for a code sent by text message and its 24 hours for one sent by email, and are a guess. [Issued recovery codes](https://pages.nist.gov/800-63-4/sp800-63b.html#issuedrecovery).
- **Two time limits.** A log code can start a reset for 15 minutes. The key that the reset makes can be activated for 10 minutes after the reset, and then the activation answers `reset-expired`. One 15-minute limit for both steps would show an owner who resets in the last minute a key that stops working before they save it. The 10 minutes are a judgement, not a measurement. They cover unlocking a password manager on another device with its second factor and a short interruption.
- **What the second limit gives away.** A reader of the log who resets first holds the key and has the same 10 minutes. The key of a late reset stays usable up to 10 minutes after its code expired, so the latest activation is just under 25 minutes after the write of the code. The code cannot start another reset after its 15 minutes.
- **One pending key, one deadline.** The Instance stores one pending reset key, so it keeps one deadline in memory, bound to the digest of that key and set only after the key is stored. A newer reset replaces both. A restart drops the deadline. In both cases the older key answers `owner-key-changed`. Both limits run on the Instance's monotonic clock, while the `written` time in the log is UTC. The activation write checks the deadline again inside its transaction.
- **The countdown.** The screen measures the time left with `performance.now()`. That clock can stand still while the computer sleeps ([MDN, ticking during sleep](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now#ticking_during_sleep)). So after a reload of the reset screen, and when that clock and the wall clock move more than 5 seconds apart, the screen stops counting, says that the time left isn't known, and lets the next Write or activation answer decide. The 5 seconds are a judgement. After an activation call whose answer was lost, the reveal keeps the key past the countdown, because the Instance may have activated it.
- **Any live code works.** A code is not bound to the browser that asked for it. Every code in the log that is younger than 15 minutes works, once, at the reset call, and the owner uses the newest. A reader of the log can use a code before the owner does. That reader can also ask for a code, so binding a code to a browser would only let a stranger who asks every minute block the owner (see the cap), and it is why the flag is off unless the installer turns it on.
- **The cap.** At most one new code per 60 seconds for the whole Instance, so the route cannot flood the log. A second request inside that window writes nothing. Its `issuedAt` names the newest code that no reset has used, or is null when every live code has been used, so the screen never sends the owner to a code that a reset already spent. A client that asks every 59 seconds keeps the log at one new line per minute and blocks nobody, because every unused code in the log still works for the owner.
- **No lock.** A wrong code writes nothing and blocks nothing. Codes do not cancel each other, and a failed attempt never stops the right code. This is the first departure above, applied to a code that can start a reset for 15 minutes.
- **Why not on Cloudflare.** The roles Metadata Read-Only and Content Read-Only open Workers Logs and `wrangler secret put` needs Editor, so a log code there would let a read-only member of the Cloudflare account take over the Instance. [Workers roles](https://developers.cloudflare.com/workers/authorization/workers/). Workers Logs do not record a request body. [Invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/).

## Route access

A route added later stays closed to everyone until its `access(...)` gate names its callers. The start-up check finds the gate by reading Hono's `app.routes`.

- A mounted app sets no `onError`, because Hono wraps its handlers and the check would then find no gate.
- An agent token gets 403 on every `owner` route, because Highlights, the Note, Settings, Export, Restore and the Proposal decisions are the owner's.
- `POST /api/settings/ai/models`, Verify and the Test calls of Settings answer every outcome of the vendor inside HTTP 200, so a 401 from a Provider, the bot or Reddit never signs the owner out. A Restore hold still answers 503.

### Gate order

- Credentials come before the body cap, so a caller with no access and a large body gets 401, not 413.
- On a route that takes the owner's session or an agent token, Hono's `csrf` check runs only for requests without an `Authorization` header, because a bearer token is no ambient credential that a foreign page could make the browser send.
- `describeDerivedRefusals` copies the `hono/csrf` rule (`CSRF_SAFE_METHODS`, `CSRF_FORM_TYPES`). A change of the pinned `hono` version must check those two lists against the new `hono/csrf`.

### Bearer challenges

- A `Basic` or empty `Authorization` header gets a plain `Bearer` challenge with no error code, because RFC 6750 3.1 gives a request that lacks authentication information no error code.
- A browser raises no sign-in prompt for a `Bearer` challenge. Chromium 156 raised a prompt for a `Basic` challenge and none for `Bearer`, by navigation and by `fetch()` (run on 2026-11-20). Firefox registers only `negotiate`, `basic`, `digest` and `ntlm`, so it raises none either (a reading of its source, not a run).

### Unrouted paths

A call with no credentials gets 401 for both an unknown path and a wrong method, because a caller who has signed in nothing must not learn which paths exist.

## The task callback credential

A task keeps its credential digest after it closes, so a late answer finds the task and gets 409, not 401.

## Agent tokens

A fast SHA-256 hash is sufficient for a randomly generated agent token.

A stored scope value that does not decode fails closed: each call that needs a scope answers 403, never 500.

## Daily budget

A short link whose alias ends at a Reddit share link counts as possibly new, whatever Item sits under the short link, because the next Paste resolves it again and can add an Item.

## Secrets at rest

- The Grok Bot webhook address goes only to the owner's session, because the bot's docs call the address partly secret.
- A Save without a key keeps the stored key only when the Provider and the address are unchanged, so a mistyped address never receives the old key.
- The Reddit session cookie never goes into a job row, a task input, an error or a log, and no redirect is followed with it.
- **A sealed value belongs to its column, and a key to the address it is sent to.** `seal` and `open` take a purpose from `SEALED_AS` and pass it to AES-GCM as additional data, so a ciphertext that someone with write access to the database copies into another sealed column does not open there. Without the binding, copying the GitHub token into the Provider key column and setting `base_url` to another host made the Instance send the token to that host. The Provider key and the Grok Bot key also bind the stored `base_url` (without trailing slashes) and the saved webhook address, because the Instance sends each key to the address in its row. Editing either column in place makes the key unreadable, and the owner saves it again with the new address. Without that, editing `base_url` alone sent the owner's real Provider key to the new host. The other secrets go to one fixed host (GitHub's API, X's API, Reddit, OpenRouter's fixed origin) and keep the purpose alone.
- **The re-seal.** `v1` values carry no purpose. `portsOf` re-seals each one it finds to `v2` when a target starts (once for each Node process, and once for each Worker isolate), reading the address from the same row for the two keys that bind one, and `open` refuses `v1`. A `v1` value under another key stays `v1` and reads as unreadable. While the re-seal stays in the code, someone who writes the database can plant a `v1` value copied from another column, and the next start re-seals it under the column and address it sits in. The binding holds in full only after `resealedOnce` and `resealed` are deleted, which waits until every Instance has started once on a build that seals `v2`.

## Request limits

The app caps request bodies itself on both targets, because Node has no cap of its own and Cloudflare's cap depends on the zone's plan (100 MB on Free and Pro).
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

`/mcp` has no rate limit of its own.
