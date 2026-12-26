# Threadsift roadmap

Ship the self-hosted web app as v1: one owner per Instance, container and Cloudflare together. Work from the top and take the first item whose needs are met. The full earlier criteria: `git show 45209431:roadmap.md`.

## Before the release candidate

1. **Finish the Daily check's removal of X content.** This code deletes saved data.
   - Get one outside review, by a model that is not Claude, of the removal code on `main`: `digest_x_posts`, the removal of lost Highlights, the blanking of AI task text and the current-Digest check.
   - When a caller sends a Digest that keeps a comment X has removed, refuse it, and take the comment's words out of search (`digest-publish.ts`).
   - Make a Digest again when it repeats about 8 words of a removed reply (decided 2026-12-17).
   - Remove only the gone passage. Today a footnote or a link reference in the post text makes the cut clear the whole Item when it holds a Highlight in that text.
   - Decide about an Item stored before `x_posts` existed: it loses all its Highlights when a quoted post or follow-up is gone. Read such Items again first, or accept the loss.
   - When X reports an edit of a quoted post that a refresh left out, act on it as on any other edit. Remove lost Highlights whichever Digest the Item carries.
   - Let the hourly cleanup of sent text also clear the `context` of old Grok Bot tasks. Merge tasks from before #1166 keep names there, and disagreement tasks from before #1092 keep titles and Summaries, also of Items the owner deleted since.

   **Done when** each fix has a test that fails without it, one with a removed reply that holds a Highlight.

2. **Fix two reads that can mix old and new data.** Both need a change to land between two database reads.
   - The list filter by web address finds the address first and reads the page second (`itemFilters`). When that Item is deleted in between, the list comes back empty although another Item matches.
   - A Related pick ranks its candidates first and reads their Digests second (`candidateDigests`). When a Digest is replaced in between, the pick can miss an Item that now fits better.

   **Done when** each has a test that fails without the fix.

3. **Start the migrations again from one baseline, and remove what only older builds need.** One change, because any new migration makes every earlier Export impossible to restore. It rewrites the migration records of every real database, so it needs the owner's yes, and a fresh Export has to restore before the old one is thrown away.
   - Drop `search_index` and its triggers, and refuse a search part with no folded text. It makes the database about 4% smaller.
   - Give an agent token a stored count of the Items it added today, and let the Daily budget read it. Today a token that may also delete gets a place back for each Item it added and then deletes (`agent-token-budget.ts`). Then drop that limit from [the security model](docs/architecture/security-model.md).
   - List the file passes in the Export manifest, so Restore refuses a forged pass folder.
   - Let the `proposals_reason` CHECK measure a value past a NUL.
   - Delete the code that serves older builds. The one-call cap of Related picks (`jobs.single_call`) can go once `select count(*) from jobs where single_call is not null and state <> 'done'` gives 0 on every Instance.
   - Add a check to the gate that fails when `migrations/meta` holds more than one snapshot.

   **Done when** both targets migrate a populated database, a word search finds its Item, and a token that deletes an Item it added today gets no place back.

4. **Delete the proof copies**, after a check of the account, the names and that they hold only test data.
   - The copy of #601: the private repository, Worker and D1 database `threadsift-601-proof`, the bucket `threadsift-files-601-proof`, the Queue `threadsift-jobs-601-proof`, its `UPDATE_TOKEN` and its access in the Cloudflare GitHub App.
   - The same resources of any scratch copy, and the abandoned branch `devin/1795274659-security-model`.

   **Done when** every one of them is gone.

5. **Prove what could lose data or leak a secret.** Record each result here, and fix what fails.
   - Export and Restore, on either target:
     - Settings gives no warning for an Export that Restore refuses for its directory size.
     - An Export says nothing about a Note or repository description over 10,000 code points or a Highlight quote over 750,000 bytes, which an older build saved and Restore refuses.
     - An Export leaves out the files and Note of an Item with an id of 0 or less.
   - On a real Worker:
     - a Restore with a post text over 1,000,000 bytes, and one whose Kept comments pass 2,000,000 bytes (1,060 Items, 21 MB, passed on 2026-12-25)
     - an Export while the library changes
     - the memory that a text-heavy page just under the HTML cap needs
     - a word search on a fresh deploy during a Tag merge
     - tokens across a redirect, and the address and error text of a bot request in the logs
   - On Cloudflare: a first install in an account that never used Workers, and a Worker rollback. New installs in an account already in use are proven (2026-12-25).

6. **Publish the read-only demo** at `https://demo.threadsift.app/`, so people can try it without an install. It has its own database and files, an owner key and no Provider.
   - Name the demo in the X developer app description first, and check X's policy on the oEmbed check.
   - Seed only the approved [demo library](docs/demo-library.md): X posts through the X API reader, each Paste with its own Digest, and the invented Reddit sample thread pasted directly.
   - Before demo mode goes on, the owner looks at the seeded Items, and `/api/settings/ai` with the owner session shows no Provider, because demo mode publishes the library.
   - Allow only GET and HEAD at the zone and limit anonymous reads per address. Change only the demo's own zone rules: the zone's rate rule covers `/api/` on every proxied host, the owner's home server included. The home server's token rule, the Free Managed Ruleset and Browser Integrity Check stay on. Keep Bot Fight Mode off, because it challenges API calls.
   - Link it from the README.

   **Done when** the address answers 200 with the read-only notice, a Paste and the AI settings fail for an anonymous caller, a burst is refused, the zone rules read back as set, `workers.dev` and preview addresses are off and do not answer, and the Daily check removes a deleted test post.

7. **Release candidate** `v1.0.0-rc.1`. It does not wait for the landing page.
   - Let the bot's script look for an update when it gets a ping. Once the Bot reports that version, a release sends the ping instead of a Digest task for a sample text whose answer is thrown away.
   - Then publish the Bot template by [Publish the template](bot/README.md#publish-the-template). It changes the owner's Bot, so it needs his yes.
   - Tag, update the demo and run the live check on that commit.
   - On real Providers: one Digest and one Topic overview each, Workers AI only within [Spending](AGENTS.md#spending); one X link through each reader; one Reddit thread through the Extension in Chrome and in Firefox.

   **Done when** each has a recorded result, the image and a prerelease with three Extension files exist, `release` has not moved, and `node tools/doc-refs.ts` exits 0.

## Release and launch

8. **Publish the landing page** at `https://threadsift.app/`. The owner builds it; an agent adds the deploy from `site/` and verifies it.
   - It says what Threadsift is, shows synthetic screenshots, gives both installs equal weight with the Workers Paid price beside the Cloudflare button, links the demo, says where Item text goes and names the licence. No tracking, forms or invented proof.

   **Done when** the address answers 200 with no cross-origin load or cookie, reads well at 360 and 1280 px in Light and Dark, a change on `main` publishes by itself, and the repository, README, store listings and Bot README link to it.

9. **Release v1.0.0.** Needs 1 to 8 and the owner's yes for the tag and the store uploads.
   - Update a copy that the Deploy to Cloudflare button made to a release with a new migration. The install and an update with the same code are proven (2026-12-25); this is not.
   - Watch the `stores` job: it has to look for a newer stable tag before it signs. That order has never run on GitHub.

   **Done when** `gh release view v1.0.0` shows it, both image platforms and `release` are at the tagged commit, the README button installs it, both stores show 1.0.0 submitted or published, and the demo and the Bot report 1.0.0. Then take "not released" out of the landing page, the README and AGENTS.md.

10. **Launch.** The owner writes and posts.
    - Show HN, r/selfhosted (check its current rules and disclose AI involvement) and the Grok Bot directory. awesome-selfhosted follows no earlier than four months after v1.0.0.
    - Put a short sourced comparison with Karakeep, Readwise Reader and Raindrop on the site.
    - When both stores have published 1.0.0, check that an installed 0.9.0 updates without a permission warning.

    **Done when** the links are recorded here.

## After v1

Rewrite each against the code before building it.

- **Session list in Settings**, with sign out of one. Done when two browsers see each other and a removed one gets 401.
- **Passkey sign-in** beside the owner key. Done when a passkey signs in on both targets, a removed one is refused, and operator reset works with all of them lost.
- **Bookmark HTML import.** Done when Chrome and Firefox exports fill the Links box with every web address and nothing else.
- **X bookmark import** through the X API. Done when it imports a test account's bookmarks up to the Daily budget. Guard the single-use refresh token, so two Connect attempts at once leave one working token. A check on the owner's account reads one page of at most 5 and saves nothing; read X's prices before setting its cap.
- **Optional X API check of Grok Bot answers**, off by default. Done when off spends nothing and on charges one post.

## Hosted product

About four weeks after 5 to 10 invited people self-host it, decide to build it or not. Ask them, because there is no telemetry. If yes:

1. **First the business:** the seller (the owner in Türkiye through a merchant of record, or a partner's EU company), Reddit's and X's written terms on stored content, a legal review (GDPR, the Digital Services Act, Turkish data and consumer law, refunds, the CLA) and payment approval. The drafts are in the private requests folder.
2. **Then `cloud.threadsift.app`:** one isolated Instance per customer, caps on AI tasks and stored bytes, registration and recovery, terms, privacy and reporting pages, subscriptions, and a paid pilot that sets the price.
3. **Limits:** Reddit and X Items stay Link-only until the terms allow more. Providers are API keys, OpenRouter Connect and the customer's own Grok Bot; no server CLI login, custom address or Workers AI.
4. **Safety checks** (items 25 to 31 of the earlier roadmap): isolation between customers, caps that refuse before work starts, no fetcher plug-ins, signed payment events, Export while suspended, a stated delay before deletion, removal of withdrawn content and a restore from backup.

## Later ideas

Only the owner promotes one.

- Keep one of the four Styles, then use more Tailwind CSS.
- Desktop and mobile apps.
- Grok Bot plugin listing, which needs OAuth on MCP.
- Raindrop, Pocket and Karakeep imports.
- Two-way Obsidian sync.
- Vault mirror for other Git hosts.

## How the list is run

One agent takes one item from start to live by [Ship a change](AGENTS.md#ship-a-change). Up to 3 items that touch different files run at once. Do not start an item that changes a design system value without the owner's answer. When an item waits or fails, write one line under it with the reason and what ends it, and go on with other work. Remove an item when its Done when passes, and fix the numbers that point at the others.

## What waits for the owner's yes

The list is in [Ask the owner only before](AGENTS.md#ask-the-owner-only-before). Three X API figures are different things:

- **Budget of this roadmap:** 20 USD in total, the owner's limit. Probes, seeding, candidate reads and scheduled checks on proof Instances count. The recorded spend is 0.23 USD (Daily check proofs, 2026-12-06). Add each later run here.
- **Balance of the account:** 80.67 USD of free credits on 2026-12-25, which expire on 2027-08-30. It is no permission to spend more than the budget.
- **Spend cap in X's console:** 20 USD for each billing cycle, set on 2026-12-25. It covers everything that uses the account, the owner's Instance included, and X refuses every request once it is reached, until the next cycle. It starts again each cycle, so it does not replace the budget.

The OAuth 1.0a user token of the test posts stays active (decided 2026-12-09).
