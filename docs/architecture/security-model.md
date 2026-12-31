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

They skip `guardedFetch`. X and GitHub calls go to fixed hosts. The Grok Bot webhook is an address the owner saves, so it is checked at Save. A POST also refuses a literal private address before it sends. The endpoint of the Daily copy comes from the operator's variables, not from Settings, so a stolen owner session cannot point it elsewhere; its secret key signs each request and is never sent.

## Made pictures

For a picture that Codex makes, the title and the Tags of the Item leave the server and go to OpenAI, also when another Provider writes the Digests. The text, the comments, the address and the Notes stay.

The picture tool of Codex opens any file that its process may read and sends it along, and a title or a Tag can hold a stranger's words. So the whole process runs under Landlock (`boundedArguments`): it can open the system programs, the CLIs, the folder of its own run and the Codex home, and nothing else of the app or the library. No boundary, no picture. The app deletes the pictures of each run from the Codex home, so that the next run cannot send them. When the app is killed during a run, that folder stays until the next start, which deletes the `generated_images` folder of a Codex home inside `DATA_DIR`. In a Codex home elsewhere it stays, because the pictures there can be the operator's own.

## Known limits

The owner accepts these limits and no others.

- The Codex process that makes a picture can read its own login, and Landlock does not limit its network.
- An owner key can be phished, and nothing locks out guessing.
- A plug-in runs with the rights of the Instance.
- A public address that NAT routes back to the host stays reachable.
- The Worker cannot check the address that a name resolves to.
- A Daily copy is not encrypted. Whoever can read the bucket reads the whole library, and whoever holds its access key can delete every copy.
- Deleting an Item frees its place, so a token with `add` and `delete` can save more new Items in a day than its Daily budget.
- With `THREADSIFT_RESET_CODE_IN_LOG` on, anyone who reads the container's log can reset the owner key.
- The Threadsift bot's model reads hostile text beside a shell that holds the agent token and the callback credential, and only the skill's prose keeps it from sending them out. The callback credential answers one task. A leaked token with `add` alone saves Items within its Daily budget and can learn whether a link is saved and read that Item's list fields. With `read` it reads the whole library. With `change` too, it can rewrite the title, Topic and Tags of every Item. No Daily budget limits that, and the owner can undo each call for 7 days.
