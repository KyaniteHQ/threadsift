# Security model

The threat model of one Instance on either install target. A security review ranks a finding higher when an attacker in scope reaches a critical asset.

## Critical assets

1. The library and its Export.
2. Credentials and the owner's authority: the owner key, passkeys, sessions, setup and reset codes, agent tokens, task callback credentials, the saved secrets and the secret key that seals them, and the sign-ins of the CLIs.
3. The host and its private network.

Provider spend and job capacity are protected, but they are not critical.

## Attackers in scope

- An anonymous caller. Public reading is intended in demo mode.
- Someone who holds a stolen agent token, task callback credential, owner session or owner key.
- A hostile site, redirect or author of saved content. Saved content stays untrusted after it is stored, and so does a Digest, because that content drives the model.
- A compromised integration.
- A compromised release pipeline or operator. The app cannot stop either, so report what they can do and which findings have no fix in the app.

## Calls that carry a credential

GitHub calls go through `guardedFetch`, and the token is sent only to `api.github.com`, also after a redirect. The other calls skip it. X calls go to a fixed host. The Grok Bot webhook is an address the owner saves, so it is checked at Save. A POST also refuses a literal private address before it sends. The endpoint of the Daily copy comes from the operator's variables, not from Settings, so a stolen owner session cannot point it elsewhere; its secret key signs each request and is never sent.

## Made pictures

For a picture that Codex makes, the title and the Tags of the Item leave the server and go to OpenAI, also when another Provider writes the Digests. The text, the comments, the address and the Notes stay.

The picture tool of Codex opens any file that its process may read and sends it along, and a title or a Tag can hold a stranger's words. So the whole process runs under Landlock (`boundedArguments`): it can open the system programs, the CLIs, the folder of its own run and the Codex home, and nothing else of the app or the library. No boundary, no picture. The app deletes the pictures of each run from the Codex home, so that the next run cannot send them. When the app is killed during a run, that folder stays until the next start, which deletes the `generated_images` folder of a Codex home inside `DATA_DIR`. In a Codex home elsewhere it stays, because the pictures there can be the operator's own.

## Diagrams of a post

A stranger writes the text of a diagram, and Mermaid builds markup from it, so a hole in Mermaid is a hole in the page that runs it. It runs in a frame that holds no right of the app: no session, no storage, no request, no popup and no way to move the page around it. The author must not even learn that the post was opened.

- The boundary is the sandbox of the frame and the policy of its page ([Delivery and headers](web-app.md#delivery-and-headers)), and never Mermaid's own settings. Never give the frame `allow-same-origin`.
- Mermaid runs at `securityLevel: "stricter"`, the text cannot change its look or its limits, and our script takes every link out of the drawing. The frame takes no pointer and no focus.
- No policy of a frame forbids it to move itself to another address. The `frame-src` of the app leaves only this Instance and the two official boxes to go to. Our script drops every part of the drawing that is not SVG, such as a `meta` refresh, so only a script could move the frame, and only the two scripts of the page run. A request of that kind carries no session cookie, because the cookie is `SameSite=Lax`, and the page takes the frame away.
- The page and the frame share one contract, `diagram-messages.ts`. The page believes only its own frame, and from it only the answer to its last question: two sides within limits, or `failed`.
- A diagram can still use the processor. Chromium runs the frame in a process of its own. Another browser can run it in the process of the page, where a diagram that hangs also stops the page, so the limits on the length of the text and the number of edges hold there.

## Known limits

The owner accepts these limits and no others.

- The Codex process that makes a picture can read its own login, and Landlock does not limit its network.
- An owner key can be phished, and nothing locks out guessing.
- A plug-in runs with the rights of the Instance.
- A public address that NAT routes back to the host stays reachable.
- The Worker cannot check the address that a name resolves to.
- A Daily copy is not encrypted. Whoever can read the bucket reads the whole library, and whoever holds its access key can delete every copy.
- With `THREADSIFT_RESET_CODE_IN_LOG` on, anyone who reads the container's log can reset the owner key.
- A diagram of a post can use the processor for up to 10 seconds. In a browser that runs its frame in the process of the page, such as Safari or Firefox, the page can hang too.
- A script that gets through both Mermaid and the policy of the diagram page could move its frame to this Instance or to one of the two official boxes. That request carries no session cookie.
- The Threadsift bot's model reads hostile text beside a shell that holds the agent token and the callback credential, and only the skill's prose keeps it from sending them out. The callback credential answers one task. A leaked token with `add` alone saves Items within its Daily budget and can learn whether a link is saved and read that Item's list fields. With `read` it reads the whole library. With `change` too, it can rewrite the title, Topic and Tags of every Item. No Daily budget limits that, and the owner can undo each call for 7 days.
