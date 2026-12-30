# Threadsift roadmap

Ship the self-hosted web app as v1: one owner per Instance, container and Cloudflare together. Work from the top and take the first item whose needs are met. The full earlier criteria: `git show 45209431:roadmap.md`.

## Before the release candidate

1. **Finish the one baseline of the migrations.** The code holds two migrations, the library and the Daily copy, and serves no older build. What is open changes the schema or the Export, so make it one change, because any new migration makes every earlier Export impossible to restore. It rewrites the migration records of every real database, so it needs the owner's yes, and a fresh Export has to restore before the old one is thrown away.
   - Give an agent token a stored count of the Items it added today, and let the Daily budget read it. Today a token that may also delete gets a place back for each Item it added and then deletes (`agent-token-budget.ts`). Then drop that limit from [the security model](docs/architecture/security-model.md).
   - List the file passes in the Export manifest, so Restore refuses a forged pass folder.
   - Let `digest_x_posts` reference `items` instead of `digests`. Today a removal of a Kept comment deletes the Digest and these rows with it, and a refresh of an Item without a Digest writes none. When X later removes a quoted post that such an Item no longer shows, a Highlight that lost its place can keep the quoted words.
   - Drop the tables `vault_settings`, with the sealed GitHub token in it, `mirror_notes` and `mirror_files`. No code writes them any more.
   - Drop the tables of the Log that is gone, `log_entries` and `log_start`, and take Log entries out of the Restore texts. Only Restore writes them. The start of a Restore and the removal of an X post delete from `log_entries`.
   - Drop the tables of the Proposals and Pins that are gone (`proposals`, its five subject tables, `merge_runs`, `pins`, `disagreement_pins` and `topic_checks`) with their triggers, the job kinds `proposals`, `topic_proposals` and `disagreement_proposals`, and the `scheduled_runs` rows of the weekly checks. Only Restore writes the tables, and the removal of an X post deletes from two of them. Take Proposals and Pins out of the Restore texts. The same change makes `tableOwners` need an owner for each table again, and removes what `tools/checks` and its docs hold for an empty list.
   - Drop what is left of the Topic overviews that are gone: the table `topic_pages` and the job kind `topic_overview` with the column `topic_id` of `jobs`. Only Restore writes the table. The delete of an Item and the removal of an X post delete from it.
   - Drop what is left of the Reddit reading that is gone: the tables `reddit_account`, with the sealed Reddit session in it, and `reddit_settings`, the columns `archived_at`, `linked_url` and `post_link` of `threads`, and the wait reason `reddit-limit`. Only Restore writes them. Delete the saved text and comments of the older Reddit threads with the code that shows them, the condition in `hasDigestSource` that keeps them from the AI, the waiting Reddit pages in `pending_pages` with the Reddit clauses of `takesPage` and `capturedPage`, and the `t1_` prefix in the comment ids.
   - Drop what is left of the Providers that are gone, the two sealed secrets first: `sealed_key` of `settings`, which an Instance that used one still holds, and `sealed_verifier` of `openrouter_connect_transactions`. Then drop that table and the column `base_url` of `settings`, and take the removed Providers out of the checks of `settings` (`ai-settings-tables.ts`). Delete the row of a removed Provider, and with it `PROVIDER_CHOSEN`, which hides that row. Take `cut-off`, `redirected` and `key-needed` out of `failure` when `topic_pages` goes: an Export of an older build can hold them. The tests that plant such rows go too.
   - Drop what is left of the reading states that are gone. Give `items` one column `opened`, filled where `read_to_end` is set or `reading_progress` has a value, and use it in `item-opened.ts`. Then drop `reading_progress`, `read_to_end` and `resurfaced_on` with their checks and the index `items_resurfaced_on`, and `no_older_on` of `database_identity`, which nothing writes any more. Take the old columns out of the Export list, the Restore cells and rules (`backup-item-table.ts`, `restore-item-cells.ts`, `restore-rules.ts`) and `SOURCE_OF_NOTHING` (`derived-rows.ts`). Put `opened` in place of the three columns in `READING_COLUMNS` (`item-revision-triggers.ts`), or opening an Item raises its revision. The tests that plant the old columns go too.
   - Add a check to the gate that fails when `migrations/meta` holds more than one snapshot.

   **Done when** both targets migrate a populated database, a word search finds its Item, and a token that deletes an Item it added today gets no place back.

2. **Publish the read-only demo** at `https://demo.threadsift.app/`, so people can try it without an install. It has its own database and files, an owner key and no Provider.
   - Name the demo in the X developer app description first, and check X's policy on the oEmbed check.
   - Seed only the approved [demo library](docs/demo-library.md): X posts through the X API reader, each Paste with its own Digest.
   - Before demo mode goes on, the owner looks at the seeded Items, and `/api/settings/ai` with the owner session shows no Provider, because demo mode publishes the library.
   - Allow only GET and HEAD at the zone and limit anonymous reads per address. Change only the demo's own zone rules: the zone's rate rule covers `/api/` on every proxied host, the owner's home server included. The home server's token rule, the Free Managed Ruleset and Browser Integrity Check stay on. Keep Bot Fight Mode off, because it challenges API calls.
   - Link it from the README.

   **Done when** the address answers 200 with the read-only notice, a Paste and the AI settings fail for an anonymous caller, a burst is refused, the zone rules read back as set, `workers.dev` and preview addresses are off and do not answer, and the Daily check removes a deleted test post.

3. **Release candidate** `v1.0.0-rc.1`. It does not wait for the landing page.
   - Let the bot's script look for an update when it gets a ping. Once the Bot reports that version, a release sends the ping instead of a Digest task for a sample text whose answer is thrown away.
   - Fix four faults of the bot's script and skill in that same bot release (`bot/scripts/threadsift.sh` and the skill): a task that closed while the bot worked does not start the next one, `update` deletes its pending mark before the update is certain, a late report of an older install replaces a newer one, and a revoked token raises no alert. Take the kinds `topic_overview`, `proposals`, `topic_proposals` and `disagreement_proposals`, which no Instance sends any more, out of the skill.
   - Then publish the Bot template by [Publish the template](bot/README.md#publish-the-template). It changes the owner's Bot, so it needs his yes.
   - Tag, update the demo and run the live check on that commit.
   - On real Providers: one Digest and one pick of Related Items each; one X link through each reader; one web page through the Extension in Chrome and in Firefox.

   **Done when** each has a recorded result, the image and a prerelease with three Extension files exist, `release` has not moved, and `node tools/checks/doc-refs.ts` exits 0.

## Release and launch

4. **Publish the landing page** at `https://threadsift.app/`. The owner builds it; an agent adds the deploy from `site/` and verifies it.
   - It says what Threadsift is, shows synthetic screenshots, gives both installs equal weight with the Workers Paid price beside the Cloudflare button, links the demo, says where Item text goes and names the licence. No tracking, forms or invented proof.

   **Done when** the address answers 200 with no cross-origin load or cookie, reads well at 360 and 1280 px in Light and Dark, a change on `main` publishes by itself, and the repository, README, store listings and Bot README link to it.

5. **Release v1.0.0.** Needs 1 to 4 and the owner's yes for the tag and the store uploads.
   - Update a copy that the Deploy to Cloudflare button made to a release with a new migration. The install and an update with the same code are proven (2026-12-25); this is not.
   - Watch the `stores` job: it has to look for a newer stable tag before it signs. That order has never run on GitHub.

   **Done when** `gh release view v1.0.0` shows it, both image platforms and `release` are at the tagged commit, the README button installs it, both stores show 1.0.0 submitted or published, and the demo and the Bot report 1.0.0. Then take "not released" out of the landing page, the README and AGENTS.md.

6. **Launch.** The owner writes and posts.
    - Show HN, r/selfhosted (check its current rules and disclose AI involvement) and the Grok Bot directory. awesome-selfhosted follows no earlier than four months after v1.0.0.
    - Put a short sourced comparison with Karakeep, Readwise Reader and Raindrop on the site.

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
3. **Limits:** Reddit and X Items stay Link-only until the terms allow more. The only Provider is the customer's own Grok Bot; no server CLI login.
4. **Safety checks** (items 25 to 31 of the earlier roadmap): isolation between customers, caps that refuse before work starts, no fetcher plug-ins, signed payment events, Export while suspended, a stated delay before deletion, removal of withdrawn content and a restore from backup.

## Later ideas

Only the owner promotes one.

- Keep one of the four Styles, then use more Tailwind CSS.
- Desktop and mobile apps.
- Grok Bot plugin listing, which needs an MCP server with OAuth.
- Raindrop, Pocket and Karakeep imports.
- A Markdown copy of the library in an Obsidian vault.

## How the list is run

One agent takes one item from start to live by [Ship a change](AGENTS.md#ship-a-change). Up to 3 items that touch different files run at once. Do not start an item that changes a design system value without the owner's answer. When an item waits or fails, write one line under it with the reason and what ends it, and go on with other work. Remove an item when its Done when passes, and fix the numbers that point at the others.

## What waits for the owner's yes

The list is in [Ask the owner only before](AGENTS.md#ask-the-owner-only-before). Three X API figures are different things:

- **Budget of this roadmap:** 20 USD in total, the owner's limit. Probes, seeding, candidate reads and scheduled checks on proof Instances count. The recorded spend is 0.23 USD (Daily check proofs, 2026-12-06). Add each later run here.
- **Balance of the account:** 80.67 USD of free credits on 2026-12-25, which expire on 2027-08-30. It is no permission to spend more than the budget.
- **Spend cap in X's console:** 20 USD for each billing cycle, set on 2026-12-25. It covers everything that uses the account, the owner's Instance included, and X refuses every request once it is reached, until the next cycle. It starts again each cycle, so it does not replace the budget.

The OAuth 1.0a user token of the test posts stays active (decided 2026-12-09).
