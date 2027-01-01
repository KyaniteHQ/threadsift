# Access: owner login, agent tokens

## Read-only demo

Demo mode publishes the whole library, with Notes, Highlights and addresses, and has no rate limit of its own. It runs no jobs: `claimNextDue`, `runJob` and `abandonRunning` do nothing in a demo, whichever target asks.

## Owner login and sessions

- Setup, sign-in and reset have no lock after failed attempts, because a lock would let anyone shut the owner out. So keys and operator codes must be random.
- Keys and tokens are stored as SHA-256 digests on purpose: 256 random bits need no slow hash.
- A session ends 30 days after sign-in and is never renewed.
- The session cookie is `Secure` with the `__Host-` prefix at every address, so no browser keeps it over plain HTTP at a name or an address of the network, and WebKit can refuse it there on loopback too. A second cookie without `Secure` for loopback was refused on purpose: cookies ignore the port, so each program that the browser opens at the same loopback name, also a port forwarded from another machine, would get a live session.
- When the check after an accepted sign-in says signed out, the sign-in page says so and what helps at this address (`signInLost`). It claims no cause, because a sign-out of every browser in between looks the same.
- Each sign-in is noted with its time for a week, and the library page names the sign-ins of other sessions, new passkeys and new agent tokens until the owner dismisses them. The note outlives a sign-out, or someone could hide by signing out. A new owner key ends all sessions and removes the notes.
- A wrong key or code answers 403, not 401, so a browser that is signed in stays signed in.

## Passkeys

A passkey is a second way in, beside the owner key. `@simplewebauthn/server` checks its answers and is loaded only then, because it would make the main file of the Worker 43% larger. The key types are fixed, because the library's default depends on the runtime and the two targets could differ.

- The challenge is signed with the stored digest of the owner key and not stored. A stored one would let any stranger write rows, or overwrite the owner's challenge and lock the owner out. The first right answer stores the challenge as spent, in the batch of its effect. A spent row stays for a second lifetime of the challenge, so that clocks that differ a little open no gap.
- Adding and removing a passkey ask for proof of the owner at every step, also after the challenge: the owner key, or the answer of a passkey of this address (`proveOwner`). Someone who can read the database can forge a challenge, and with a stolen session that alone would be enough to add one. They cannot forge the answer of a passkey. A challenge names its session and the one change it may confirm, and the batch of that change spends it. Changing the owner key asks for the owner key alone.
- After a sign-in with the owner key the browser may add a passkey by itself (`addPasskeyQuietly`). Only then the server accepts a passkey that was made without a touch or a person check, because the same call carries the owner key. The library page names the new passkey.
- The user id of a passkey is derived from the database identity and the origin and not stored. A provider keeps one passkey for each user id and host name, so with one id for every port a new passkey would replace the one of another Instance. A finished Restore makes a new identity: older passkeys keep working, and the browser is no longer told about them.
- The browser tells the provider which passkeys still count (`keepOnlyPasskeys`, `forgetPasskey`). A wrong signal hides a passkey that works. So it goes out only after a list that no add overlapped, after a removal, after a refusal with a code, and after the 404 `passkey-removed`, which needs the user id of this address. An unknown passkey of another port answers 403. When an add gets no answer, nothing is signalled, because the server may have stored it, and Settings says that a passkey may be left on the device. The Modern Web Guidance signals there too.
- Renaming a passkey needs only the session, because a name grants nothing.
- Settings offers to add a passkey also in a browser that has no store of its own, because a security key works there.
- Sign-in checks an answer against the origin saved with the passkey, never against the request. A browser binds a passkey to a host name without its port, so a program on another port could collect an answer and name its own address in the headers.
- Browsers allow passkeys only at `https` with a name, or at localhost, so `http://127.0.0.1` shows why there is no form to add one.
- A new owner key, by change or reset, removes every passkey: a thief who held the old key could have added one. A normal change does not revoke agent tokens. Signing out every browser and a Restore keep passkeys, and an old copy of the database file brings back the passkeys of its day.
- `/api/session` tells anyone whether a passkey exists for this address, because the sign-in page needs it. It names no passkey.
- A build from before passkeys leaves them in the database, and its key change does not remove them. After a rollback and a new owner key, remove each passkey once the newer build runs again.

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

- A sealed value is bound to its column. The Grok Bot key is also bound to its address, so someone who can write the database cannot send the key to another host. For the same reason a Save keeps the stored key only when the address stays the same.
