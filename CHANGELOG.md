# Changelog

## Unreleased

### Before you update

- Let a running Restore end, or cancel it and wait until the cancel has finished, before you update. A migration adds the table `database_identity`, another adds the Topic of each Topic overview job (`jobs.topic_id`), another lets an API Provider's AI settings store an effort, another adds the table `threadsift_bot` and migration 0022 adds the Article word count, so a Restore that still runs a phase with the release check when the update applies them ends `failed` with `other-release`.
- Take a new Export after the update. Restore accepts only an Export of the migration the Instance runs, so it refuses an Export taken before this update.
- Save a Note you are writing before you update. The first time you open the updated web app signed in, it deletes the Note drafts and Restore upload fingerprints that the older web app stored. A Restore upload that stopped half sent then accepts the next file you choose, so choose the same zip again.
- On Cloudflare, an overview job that the previous Worker opens while the deploy runs has no Topic. It runs when the previous Worker claims it, and it ends without a run when the new Worker claims it. Its Topic runs again at its next Digest, at Try again, or when the owner accepts an overview-gap Proposal.
- Migration 0024 stores why each Item's last Digest failed. Each Item that shows a failed Digest keeps `key-refused` when its latest Digest task was refused for a wrong key, so saving the Provider again retries it, and shows `gave-up` otherwise. The migration keeps the old column `digest_failed`, which no release reads, so the previous Worker keeps answering during a Cloudflare deploy. A Digest that fails on the previous Worker while the deploy runs shows no failure on the new one, and its Digest runs again at the next refresh of that Item or the next Provider save. A later migration drops the old column ([CI, releases and rollback](docs/architecture/ci-releases-and-rollback.md#the-reason-of-a-failed-digest)).
- Migration 0025 adds the column `items.reading_progress`. It changes no row, and the previous Worker keeps answering during a Cloudflare deploy. An Export that it makes then carries no reading progress, and Restore reads that as none.
- Let a running Export finish before you update. An Export that the update finds stopped inside an Item ends `failed` with "The export stopped because this instance was updated while it ran.", and you start a new one.

- Migration 0026 changes owner sign-in. Rename `PASSWORD_RESET_CODE` to `OWNER_RESET_CODE` if you have it configured. Each configured `SETUP_CODE` and `OWNER_RESET_CODE` needs at least 32 characters. A shorter code stops the container at startup and the deploy command refuses it. Your previous owner password can no longer sign in. [Reset the owner key](docs/guides/self-hosting.md#reset-a-lost-owner-key) to get a new key. Sessions expire 30 days after sign-in.
- Migration 0027 adds the agent token that the Instance accepts the Threadsift bot's release reports from, and sets it to the newest agent token named "Threadsift bot", the name Bot setup gives it. A bot that uses a token with another name gets `forbidden` from `update` and stops updating itself: press **Create token** in step 2 of Bot setup and give the bot the new token. This release expects bot-v21.
- The first start of this release seals each saved secret again in a new form, bound to what it is for and, for the Provider key and the Grok Bot key, to the address it is sent to. An older release cannot open the new form, so after a rollback every saved secret reads as unreadable: save each one again in Settings, or restore the database from before that start. A change of the Provider address or the Grok Bot webhook address now needs the key again.
- On Cloudflare, Version URLs are off (`preview_urls` is `false`). Add `THREADSIFT_PUBLIC_ORIGIN` as a plain-text variable of the Worker, under Settings, then Variables and Secrets, with the `https://` origin of your host. The Worker then answers 403 to the API, `/share`, `/mcp` and pages on any other host, `workers.dev` included ([Let another person through Cloudflare Access](docs/guides/self-hosting.md#let-another-person-through-cloudflare-access)).

### Added

- A List row and a Grid card show a 2px accent line along their bottom edge when you have read into the Item, as wide as how far down the Reader you scrolled. The Instance keeps the progress, so a second browser shows the same line. An Item you never scrolled in shows none, and scrolling back to the top clears it. The line does not change the Item's Read state. An Export carries the progress and a Restore writes it back, and the daily check of X posts clears it when it removes an Item's X content.
- When a Digest fails, the Reader's note names the cause in plain words, from a fixed list of ten: the Provider rejected the key, did not answer, refused the text, returned an unusable answer, rejected the model or effort, or is not set up, or the Item's text could not be read, is too long, or is empty, or the Digest ran out of tries. Try again works as before, and a later Digest that succeeds removes the note. An Export carries the reason and a Restore writes it back, and the zip holds no Provider key, so a restored note can name a cause the new Instance does not have.
- An Article's List row and Grid card show its estimated reading time beside the saved time. Older Articles gain an estimate when a refresh saves their text again.
- Settings has a Threadsift bot section. It shows the bot release this Instance expects beside the release the bot runs and when the bot last reported, and it holds the choice to install bot updates automatically, which is the default, or when asked. A Threadsift bot of bot-v14 or later reports its version after it answers a webhook task and when a bookmark sync reads its cursor, and with automatic install on it installs the expected release when that is newer than its own. A bot from before bot-v14 follows the Instance after you say "update threadsift" once in its chat. The bot reports with the agent token that Bot setup created.
- Anthropic, xAI and OpenRouter get an Effort list in the AI settings, under Model, with the levels the Provider's own model list reports for the chosen model. A level you choose goes with every AI task in the Provider's documented parameter, and Model default sends none. OpenAI and a compatible URL report no levels, so they show none. OpenRouter's Connect does not save an Effort.
- Each release attaches the Extension's Chrome zip, Firefox zip and source archive, and each stable release is submitted to the Chrome Web Store and Firefox Add-ons. The Chrome upload is a CRX signed with a key that lives outside the owner's Google account, and the item is opted in to the store's Verified CRX uploads, so the store takes no update that this key did not sign. A daily check reports when a store rejects, takes down or warns the Extension, or still shows an older version 21 days after a release.

### Changed

- Bot setup's **Create token** makes the bot's agent token with the Add scope, and with Read only when you tick "Let the bot read the library". The reveal shows the token's scopes.
- Try again, and a token with the `digest` scope, runs a Digest only when the Item has none, its Digest failed or its stored Digest does not read. Otherwise the route answers with the Item as it is.
- A refresh that fetches the same text, comments and linked address as the Item holds keeps a Digest that reads and has not failed, and runs no Provider for it. An Item whose Digest failed or does not read still queues a Digest. The Reader still shows the refreshed comment scores and dates.
- With the Grok CLI as the X fetcher, each X fetch runs the CLI twice, once to list its tools and once to fetch. The first fetch after the app starts, and the first fetch on a binary that the app's own update did not install, runs it 3 times, because a probe run joins the listing run. A binary that the app's update installed was checked before it replaced the old one, so its first fetch runs the CLI twice.
- Sign in with an owner key. Setup, reset and **Change owner key** show a pending key for you to save and activate. If the reveal fails to load, you can request another key with the same code or current key. Activating a change or reset ends your other sessions.

### Fixed

- The link to GitHub's new token page asks for an expiry of 365 days. GitHub's form refused the 366 days the link asked for before. Choose a shorter expiry when the form reports a lower limit.
- The Extension installs only on Firefox 140 or newer, the first version with Firefox's built-in consent screen for the data the Extension declares.
- A Topic overview run works for the Topic it was opened for, also when its owner Item moves to another Topic first, and a run that gives up marks that Topic.
- A Topic merge moves the queued overview jobs of the merged-away Topic to the Topic it went into, and closes a running one, so the merge opens a new run for that Topic.
- An Export of an Item that is refreshed between two slices of its own files holds every image and post text file of the newer version, and one note.
- An unsaved Note draft, the check that a resumed Restore upload uses the same file, and a tab's reading places no longer carry over to another database at the same address, where Item and Restore ids start at 1 again. Each database has its own random name, and a Restore gives the database a new one when it finishes. A Restore therefore also drops the unsaved Note drafts that browser kept for the library before it.

### Security

- Export and Vault notes write a link, a link reference definition or an unstored image as plain text when its address is not http, https, mailto, a `#` anchor in the same note or a stored file. A saved `javascript:`, `obsidian:` or `file:` link no longer acts in Obsidian or on GitHub. A comment indented with tabs no longer becomes raw HTML in a note.
- A Vault wikilink label shows a title or Topic name that holds HTML, `![` or `%%` as text.
- Link text in an X post that holds `$'` or `` $` `` no longer makes the shown text grow.
- Only the agent token that Bot setup created can report the bot's install, so another token can no longer hide a bot that is behind or refused.
- The callback routes check the task credential before they read the request body.
- Changing or removing the Grok Bot ends the callback credentials already sent to the old address.
- Sign-out removes unsaved Note drafts and the other per-library entries from the browser, and a signed-out tab writes none.
- A Restore refuses a zip whose entries overlap or whose directory holds more records than it declares, Highlights outside the selector limits, and ids or file keys above 2^48. It fails every AI task the zip left running.
- A page with many `<title>` elements inside deep SVG no longer stalls the title read, and Tag and Topic merge candidates are capped at 80 for each loose key.
- The Grok CLI X fetch checks the CLI's tool list before each fetch and keeps a renewed login only from a run that exited cleanly.

