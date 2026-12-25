# Access: owner login, agent tokens, MCP

## Read-only demo

Demo mode publishes the whole library, with Notes, Highlights, addresses and vault paths, and has no rate limit of its own. It runs no jobs: `claimNextDue`, `runJob` and `abandonRunning` do nothing in a demo, whichever target asks.

## Owner login and sessions

- Setup, sign-in and reset have no lock after failed attempts, because a lock would let anyone shut the owner out. So keys and operator codes must be random.
- Keys and tokens are stored as SHA-256 digests on purpose: 256 random bits need no slow hash.
- A session ends 30 days after sign-in and is never renewed.
- A wrong key or code answers 403, not 401, so a browser that is signed in stays signed in.

## Change and reset the owner key

- The reset code in the log (`THREADSIFT_RESET_CODE_IN_LOG`, off by default) exists on the container only, because Cloudflare's read-only roles can read a Worker's logs. Whoever reads the log can take over the Instance, so leave it off behind a log shipper or a hosting dashboard.
- A new Cloudflare secret reaches the copies of a Worker one by one, so the reset screen repeats its request for up to 30 seconds.

## Route access

- A new route is closed until its `access(...)` gate names who may call it. A mounted app sets no `onError`, or the check at start-up cannot find the gate.
- An agent token gets 403 on an owner route.
- The gate checks credentials before the body cap, so a caller without access gets 401 and never 413.
- Settings answers a vendor's refusal inside a 200, because a 401 passed on would sign the owner out.
- A Hono upgrade needs a new look at `CSRF_SAFE_METHODS` and `CSRF_FORM_TYPES`, because they copy Hono's own rules.
- The share route needs `Sec-Fetch-Site: same-origin` and an `Origin` with the request's host. It compares only the host, because the container sees HTTP behind a TLS proxy.

## Secrets at rest

- A sealed value is bound to its column. The Provider key and the Grok Bot key are also bound to their address, so someone who can write the database cannot send a key to another host. For the same reason a Save keeps a stored key only when the Provider and the address stay the same.
- The Reddit cookie never enters a job, a log or an error, and follows no redirect.

## MCP

Each request gets a fresh server. The SDK checks no token, `Host` or `Origin`, so the app's gate and body cap run in front of it.
