# Threadsift roadmap

Ship the self-hosted web app first. Each Instance has one owner. Release the container image and the Cloudflare deploy button together. Make the landing page and the read-only demo public before v1.

- [Before the release candidate](roadmap.md#before-the-release-candidate)
- [Release and launch](roadmap.md#release-and-launch)
- [After v1](roadmap.md#after-v1)
- [Hosted product](roadmap.md#the-hosted-product)
- [Later ideas](roadmap.md#later-ideas)
- [Run the list](roadmap.md#how-the-list-is-run) · [Owner approvals](roadmap.md#what-waits-for-the-owners-yes) · [Update the roadmap](roadmap.md#update-the-roadmap)

## Pick the next item

1. Wait for the owner to start a run. Before assigning work, read [How the list is run](roadmap.md#how-the-list-is-run).
2. Scan from the top after each item. Take the first open item with work that can proceed and whose **Needs** and section prerequisites are met. Skip dropped items and those blocked by `WAITS:`, `NOT RUN:` or `FAILED:` until the [status table](roadmap.md#update-the-roadmap) allows a retry. Only those prerequisites apply. A tick or an owner-approved drop satisfies a dependency, including one removed from this file.
3. For **WAITING** items, finish the available part, record what ends the wait and ask the owner when present. Continue with independent work. Respect the [screen approval rule](roadmap.md#what-waits-for-the-owners-yes).
4. Tick only after every part of **Check** passes. Keep evidence and status lines under the item as described in [Update the roadmap](roadmap.md#update-the-roadmap).

## Before the release candidate

The owner builds the landing page. The demo can proceed independently. Use the Cloudflare account that owns the active `threadsift.app` zone and holds `threadsift-live` for both [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Whichever ships first records the account choice and zone plan in [Decisions and evidence](docs/architecture/decisions-and-evidence.md). The zone was on Free at the 2026-12-10 API check.

- [x] 1. **Land the redesign of the web app.** **Screen** Every page of the web app.
  - One PR brings six Styles with a layout each, reading as a full page, the Shelf, the Views, delete with Undo and five Look settings. [Decisions and evidence](docs/architecture/decisions-and-evidence.md#the-look-and-the-reading-page) holds the reasons.
  - The owner approved the screenshots of every page in the six Styles and in Light, Dark and Sepia, at 360 and 1680 px, on 2026-12-24: 12 pages before [PR #1140](https://github.com/KyaniteHQ/threadsift/pull/1140) landed, and the other pages with [PR #1142](https://github.com/KyaniteHQ/threadsift/pull/1142), which repaired their visual faults. The social preview is set in the repository's settings.
  - **Check** The gate, `smoke:worker` and `smoke:container` pass on the commit that lands. The README pictures, the pictures of the Style tiles and the [social preview](docs/assets/social-preview.png) show the finished pages. After the landing, the owner uploads the social preview in the repository's settings.

- [ ] 2. **Publish the landing page.** **WAITING (owner builds it).** **Screen** Landing page. The orchestrator verifies the owner's work.
  - Build static files in `site/` independently of any Instance. Deploy Cloudflare static assets at `https://threadsift.app/` on demand and on changes to `site/` on `main`. Run the workflow only in `KyaniteHQ/threadsift`. Record why the future hosted service rules out [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).
  - Keep the following order and follow the [product brief](PRODUCT.md#interface-voice).
    1. Describe Threadsift in one line and say v1 is not released yet.
    2. Show the README screenshots of synthetic Items.
    3. Once item 3 passes, show **Try the demo** with a note that the sample library is read-only. Until then omit the button.
    4. Explain sifted threads and the library wiki.
    5. Give both installs equal weight. Podman or Docker needs a PC or server, a data volume and a secret key. Put “needs Workers Paid, 5 USD a month” beside the Cloudflare button.
    6. List Providers by install target. Explain one Digest call per new Item unless its Paste includes a Digest, plus calls for Topic overviews, Related Items and Proposals.
    7. Cover the paste box, Import, Extension, Web Share Target, HTTP API, MCP and Grok Bot.
    8. Explain what stays on the Instance, what the Vault mirror writes, and when Item text goes to the chosen Provider. Without a saved Provider no Item text goes to one.
    9. Name AGPL-3.0-only and the contributor licence agreement. Link to the repository and guides.
  - **Check** Run `pnpm run site:build`. Serve the resulting `index.html` at `/`. Verify the content above, including headings and labels. Exclude user counts, testimonials, a Threadsift price, forms and analytics. Observe zero failed requests, cross-origin loads or cookies.
  - Check Light and Dark Themes. Install cards sit side by side at 1280 px and stack at 360 px. The first screen says “not released yet”. Verify the title, description, canonical URL and [social preview](docs/assets/social-preview.png) as `og:image`.
  - Verify the gate fails on a broken site build. Document `site/` in [Repository layout](docs/architecture/repository-layout.md) and the workflow in [CI, releases and rollback](docs/architecture/ci-releases-and-rollback.md).
  - Verify `curl -sI https://threadsift.app/` returns 200, both cards appear and a wording change on `main` publishes automatically. Disable or redirect `workers.dev`. Check `gh repo view --json homepageUrl --jq .homepageUrl`, the README, Extension listings and bot README all point to `https://threadsift.app/`.

- [ ] 3. **Publish the read-only demo.** Use `https://demo.threadsift.app/`, a separate empty database and file store, an owner key and no Provider.
  - **Seed** The orchestrator loads only the approved [demo library](docs/demo-library.md) with demo mode off. Supply a prepared Digest with every Paste. Keep the owner's library private. Link articles to their sources and repositories to their licences and source repositories.
  - Before reading X, name the public demo in the X developer app description. Use only the X API reader. Follow X display requirements and retain the daily check. Paste the content of the invented Reddit sample thread directly.
  - **Before public access** Verify that `/api/settings/ai` shows no Provider with the demo owner session, then enable demo mode. The owner approved the list on 2026-12-05 and must approve the seeded Items separately. Disable the Worker's `workers.dev` and preview addresses.
  - **Traffic limits** Use a Workers binding for anonymous reads per visitor address. The owner's initial estimates are 120 reads per 60 seconds and a zone block of 10 seconds above 60 requests per 10 seconds. The Free plan's [rate rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) covers paths starting with `/api/` on **all** proxied hosts, including the home server Instance.
  - The orchestrator alone changes the zone manually with zone rights. Preserve the home server token rule. After seeding, allow only GET and HEAD on the demo host. Keep Free Managed Ruleset and Browser Integrity Check on. Keep Bot Fight Mode off to avoid API challenges and scripts blocked by the content policy. Block AI training crawlers and allow AI search and agents.
  - **Check** Verify the account decision, owner approval and seeding requirements above, including `x-api` on every X Item. A scheduled daily check removes a deleted owner test post. Observe `curl -sI https://demo.threadsift.app/` returning 200 and the library showing its read-only notice. Anonymous AI settings access and a Paste via curl fail. The zone blocks the Paste. Confirm both alternate addresses are off via the API and `workers.dev` does not answer.
  - From one address, exceed the binding rate below the zone threshold and observe the Worker's refusal, allowing for Cloudflare's documented lag. Read back both zone rules and `bot_management`. Expect `fight_mode=false`, `ai_training=block` and `ai_search`, `ai_user` and `ai_bots_protection` disabled. Record expressions, limits, reasons and candidate and stable update steps in [CI, releases and rollback](docs/architecture/ci-releases-and-rollback.md).

- [ ] 4. **Link the demo.** **Needs 3.** **WAITING (owner, button only).** Land the README link on its own as soon as item 3 passes. It changes no screen. Leave this checkbox open until the owner's button passes on the live page in item 2.
  - **Check** The README names and links the demo. **Try the demo** opens it from the published page beside the read-only sample library note.

- [ ] 5. **Compare alternatives.** **Needs 2.** **Screen** Comparison page.
  - **Check** Publish a short comparison on the landing site from `site/` with Karakeep, Readwise Reader and Raindrop. Source each claim on the day it is written. The orchestrator writes and reads back the launch fact sheet in the [private requests folder](roadmap.md#how-the-list-is-run). Include install routes, Providers, demo address, licence and each comparison claim with source and date.

- [ ] 6. **Check the docs against the product.** **Needs 1–5.** Exclude only parts waiting solely on a store or another external party. The owner's landing page is required.
  - **Check** Apply the [docs rules](docs/agents/changing-code.md#docs-commit-messages-and-pr-bodies) to all changed behaviour, including removed items. Each [open claim](docs/architecture/open-items-and-unverified-claims.md) has a named proof run or stays open.
  - The self-hosting update guide explains that [Restore requires the same database migration](docs/architecture/export-backup-and-restore.md). An Export from before a migration cannot be restored after it.
  - Read every match from `rg -ni 'password_reset_code|password' docs README.md PRODUCT.md GLOSSARY.md web/src package.json`. Remove obsolete owner password, password sign-in and `PASSWORD_RESET_CODE` references. Run `node tools/doc-refs.ts` and require exit 0.

## Release and launch

Follow [Releases](docs/architecture/ci-releases-and-rollback.md#releases) for versioning, image tags, titles and notes. **Immediately after ticking item 8, ask the owner to send both requests in items 14 and 15 before starting item 9.** Continue while the replies are pending.

- [ ] 7. **Publish and verify the candidate.** **Needs 1–6** with the same external-wait exception as item 6.
  - Before tagging, verify the expected `bot-v` release with `tools/bot-release.sh published`. The owner pushes any missing [Bot tag](docs/architecture/extension-and-threadsift-bot.md#release) before continuing. With owner approval follow [Publish the template](bot/README.md#publish-the-template), steps 2–7. In a fresh session verify the public template carries the expected setup skill and confirm removal of the setup copy from the owner's library.
  - With approval tag `v1.0.0-rc.1` and update the demo. Dispatch the live check while `main` is at the tag. Verify the workflow checked out that commit.
  - Run one Digest and one Topic overview on each Provider with a key. Restrict Workers AI to manual proof on a scratch Worker within [Spending](AGENTS.md#spending). Exercise every AI task kind through the owner's Grok Bot and the Extension on a Reddit thread.
  - Check X through each reader. For the API reader the owner pastes one link on the candidate with a Provider saved. The orchestrator reads back the Item, reader and Provider-generated Digest.
  - Deploy a fresh candidate on Cloudflare. Rehearse the [two-step update](roadmap.md#update-a-copy-from-before-the-baseline) on a scratch copy created from `release` by the README instructions with synthetic Items. Override the second update ref only on this copy to `refs/tags/v1.0.0-rc.1`.
  - **Check** Record each run URL or private output path under `RECORD:`. Verify the image published, `release` did not move, the store job skipped and the prerelease has all three Extension files. Verify the demo runs the candidate and its guide covers every candidate and the latest stable release. The manually deployed scratch copy reports the candidate version and retains its Items.
  - On the fresh candidate deployment, verify and record the output of three checks: a word search during a Tag merge, a Restore with a post text over 1,000,000 bytes, and a Daily check on a stored reply that no Digest kept, that has an attached Highlight and that the Daily check reports gone. The parent post stays available and no other withdrawal sends the Item through a full refresh. The Daily check removes the reply, the Highlight and its search part and keeps unrelated content. Record setup failures and other errors separately.
  - On the scratch copy, during its second update, verify a word search in the window between the D1 migration and the Worker publish. Record evidence that migration 0004 applied, the previous Worker still served, and the search returned a known synthetic Item before the candidate Worker took traffic.

- [ ] 8. **Release v1.** **Needs 7.** Obtain approval for the `v1.0.0` tag and store uploads. Update the demo.
  - **Check** Verify `gh release view v1.0.0`, both image platforms and `release` at the tagged commit. The store summary shows Chrome `PENDING_REVIEW` or `PUBLISHED` and a new listed Firefox version for `1.0.0`. The owner's Bot reports the expected release and the demo answers with `1.0.0`.

- [ ] 9. **Drop the old search index.** **Needs 8.** In the first release after `v1.0.0`, write and land the next migration. It drops `search_index` and its triggers and refuses an insert of a search part with no folded text, which closes the window in which the previous release can write a pending part ([Deploying beside the previous release](docs/architecture/database-and-search.md#deploying-beside-the-previous-release), [Migrations](docs/architecture/database-and-search.md#migrations)). Landing the PR waits for the owner's yes ([What waits for the owner's yes](roadmap.md#what-waits-for-the-owners-yes)).
  - The release notes say that a release with that migration replaces only a release that carries every migration before it, and that a Cloudflare copy still on a release before `v1.0.0` updates through `v1.0.0` first.
  - **Check** On the container and on local D1, start from a database migrated through every earlier migration that holds an Item whose distinctive word sits only in a pending part, one with no folded text. Verify in this order: a word search for that word answers 503. Applying the new migration leaves the pending part in place. An insert of a part with the folded text omitted or `NULL` is refused, and one with folded text or an empty folded string is accepted. The real indexing sweep leaves no part pending, and the same search then answers 200 with that Item. `search_index` and its triggers are gone, and the `search_words` integrity check passes. Verify the release notes carry both statements above.

- [ ] 10. **Update and retire the proof copies.** **Needs 8.** Run the [two-step update](roadmap.md#update-a-copy-from-before-the-baseline) on the proof copy from #601. Once `release` carries a later release than `v1.0.0`, its second update ref is `refs/tags/v1.0.0`, because a Worker from before the baseline cannot serve a database that carries item 9's migration. Before then, or when the update runs before that release, it follows `release`.
  - **Check** Record one of two outcomes before cleanup. If the update ran, verify the workflow opened the `v1.0.0` PR, the new database ID survived and the manual deploy reports that version. Add the result and manual deploy to item 7's `RECORD:` line. If the update could not run, record the blocker here instead.
  - In either case, after owner approval delete both copies and verify each removal. For #601 remove the private repository, Worker and D1 database named `threadsift-601-proof`, bucket `threadsift-files-601-proof`, Queue `threadsift-jobs-601-proof`, the copy's fine-grained `UPDATE_TOKEN` and repository access in the Cloudflare Workers and Pages GitHub App. Remove the scratch copy's repository, Worker, D1 database, R2 bucket, Queue and token too.

- [ ] 11. **Announce v1 on the landing page.** **Needs 2 and 8.** **Screen** Landing page.
  - **Check** In one PR update the landing page, README and [agent instructions](AGENTS.md). Verify the published page names the release and removes “not released”. The container card and pull command must use the stable release tag instead of `main`. Verify the package API lists that tag and the Cloudflare button stays on `release`.

- [ ] 12. **Verify store updates and listings.** **Needs 8.** **WAITING (stores, then owner).** Wait for both public listings and the daily status run. The owner controls the developer accounts.
  - **Check** Record dates and browser versions under “Extension in real browsers” in [Open items and unverified claims](docs/architecture/open-items-and-unverified-claims.md). Update Chrome and Firefox from `0.9.0` to `1.0.0`. If Firefox never published `0.9.0`, verify its first update after `1.0.0`.
  - Both Extensions stay enabled without a permission warning before the click. Record any store review hold. Check each listing for the description, data disclosure and justification of every permission, including cookies and `webRequest`. Change only the named docs and add any defect to the roadmap.

- [ ] 13. **Publish the launch materials.** **Needs 5, 8 and 11.** **WAITING (owner).** The owner writes and submits all four from the owner's accounts, one at a time. Where allowed, the orchestrator and agy CLI assist. Use item 5's fact sheet and keep drafts in the private requests folder.
  - For [Show HN](https://news.ycombinator.com/newsguidelines.html) and [awesome-selfhosted](https://github.com/awesome-selfhosted/awesome-selfhosted-data/blob/master/CONTRIBUTING.md), agents only check facts, rules and eligibility. The owner writes both texts. Wait at least four months after `v1.0.0` for the owner to open the awesome-selfhosted PR.
  - For r/selfhosted, check the current rules. Projects under three months use a top-level comment in the submission week's New Project Megathread, as in [this example](https://www.reddit.com/r/selfhosted/comments/1yc85dd/new_project_megathread_week_of_03_dec_2026/). [Disclose AI involvement](https://www.reddit.com/r/selfhosted/comments/1sey9ch/quarter_2_update_revisiting_rules_again/) in either format.
  - **Check** Record URLs for Show HN, the Reddit post or comment and the PR here. Add the Grok Bot directory URL or submission confirmation.

- [ ] 14. **Obtain Reddit's terms in writing.** **Needs 8.** **WAITING (owner, then Reddit).**
  - WAITS: The draft is in the private requests folder. The owner sends it immediately after item 8.
  - Ask what a paid service may store and whether a free public demo may show real threads with or without the Data API. Cover the Extension, Arctic Shift, connected accounts, posts and comments, Provider Digests, Topic overviews, Export and source deletion. Check [Developer Terms section 4.1](https://redditinc.com/policies/developer-terms) for browser-supplied content too. Keep the demo sample until permission arrives.
  - **Check** Record the sent date and written answer or latest follow-up date in [Decisions and evidence](docs/architecture/decisions-and-evidence.md). Update the [hosted rules](roadmap.md#hosted-product-after-the-first-release) from the answer.

- [ ] 15. **Obtain X's terms in writing.** **Needs 8.** **WAITING (owner, then X).** Use the four questions listed in item 23 to draft the request in the private requests folder. Do not wait for that review. The owner sends them immediately after release.
  - **Check** Record the sent date and answer or latest follow-up date in [Decisions and evidence](docs/architecture/decisions-and-evidence.md). Record each answer and update the [hosted rules](roadmap.md#hosted-product-after-the-first-release) accordingly.

- [ ] 16. **Decide whether to build the hosted product.** **Needs 8.** **WAITING (owner).** The owner invites an estimated 5–10 people to self-host for about four weeks. Use reports and public numbers without adding telemetry.
  - **Check** Record dates, invite and response counts, anonymous reports on installation, continued saving and reading, trust in Digests and wiki use. Include dated stars, issues, Extension store user counts and container pulls in [Decisions and evidence](docs/architecture/decisions-and-evidence.md).
  - Record the owner's dated decision. Tick on **build** or **do not build**. For the latter mark items 25–31 `DROPPED:`. On **later**, leave this item and those items waiting. The owner can repeat the trial.

### Update a copy from before the baseline

For items 7 and 10, verify the copy's target database ID before the workflow runs. Get approval before merging any PR containing a migration, including in a copy. Keep Workers Builds disconnected. The proof repository uses a different Cloudflare account from its original [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/). Deploy each merge manually with `pnpm run deploy` from the copy's clone. Verify neither merge has a Workers Builds check.

1. The owner creates a fine-grained token for that repository alone, with read and write access to Contents, Pull requests and Workflows. Save it and any replacement as that repository's `UPDATE_TOKEN`. The original #601 token expires on 2027-02-23. If expired, the owner replaces it and deletes the old one. Record only the replacement's name under item 10.
2. In the copy's workflow, fetch the last commit before the baseline for the first update. Before deploying, compare the migration names at that commit (`git ls-tree -r --name-only <ref> migrations`) with the names in the copy's `d1_migrations`. Merge the update PR and verify the deploy applies exactly the missing files and that the ledger then holds all 29 pre-baseline names, as [Upgrade rehearsal](docs/architecture/upgrade-rehearsal.md) and the precondition of [Moving a database onto the baseline](docs/architecture/ci-releases-and-rollback.md#moving-a-database-onto-the-baseline) describe.
3. From the baseline checkout follow [Moving a database onto the baseline](docs/architecture/ci-releases-and-rollback.md#moving-a-database-onto-the-baseline). Confirm the copy's database again before the ledger step. Never use `--env live`. Verify `d1_migrations` contains only `0000_baseline.sql`.
4. Fetch the second ref specified by the item, merge the second PR and deploy. Check the version and retained data before cleanup in item 10.

## After v1

Every item here **needs 8**. Rewrite each against the current code just before building it.

- [ ] 17. **List and end sessions.** **Screen** Settings. Record browser name, sign-in and last use. Keep the [30-day expiry](docs/architecture/access-owner-login-agent-tokens-mcp.md) and exclude sessions from Export. Omit visitor addresses because proxies make them unreliable.
  - **Check** Sign in on two browsers. Each lists both sessions and marks its own. A call on a later day changes last use. **Sign out** on the other row removes it and the other browser's next call returns 401.

- [ ] 18. **Add passkey sign-in.** **Screen** Settings and sign-in. Let the owner add, name and remove multiple passkeys. Keep owner-key sign-in and [operator or container log reset](docs/architecture/access-owner-login-agent-tokens-mcp.md#change-and-reset-the-owner-key) without email.
  - **Check** On both targets use a browser with a virtual authenticator. Add a passkey and sign in. Refuse a removed passkey. Offer passkey sign-in only while one is stored. Verify operator reset after losing every passkey.

- [ ] 19. **Import bookmark HTML.** **Screen** Import. Parse in the browser without a new dependency.
  - **Check** Import desktop Chrome and Firefox exports. The Links box contains every bookmarked web address and nothing else. Skip folders, `javascript:` and `place:` entries. Verify CSV with a `url` column still works and apply [Interface voice](PRODUCT.md#interface-voice).

- [ ] 20. **Import X bookmarks.** **Screen** Settings. Check whether a migration is needed. Use OAuth 2.0 with PKCE, scopes `tweet.read users.read bookmark.read offline.access` and a guarded write for each single-use refresh token. Define probe S6 in [X API probe](docs/architecture/ci-releases-and-rollback.md#x-api-probe).
  - **Owner account limit** S6 and every check read only the first page with `max_results` at most 5. Probes and checks must not import anything into the owner's library. The owner chooses and pastes bookmarks to keep. Use a test account for a full import or leave that run to the owner. Recheck [X pricing](https://docs.x.com/x-api/getting-started/pricing) before setting the cap.
  - **Check** S6 connects and reads within both caps. Two simultaneous Connect attempts leave one working token. On a test account verify root posts first, replies later and a stop at the daily limit. Record reasons and limits in [Fetchers](docs/architecture/fetchers.md) and update the key guide.

- [ ] 21. **Offer API verification of Grok Bot answers.** **Needs 20.** **Screen** Settings. Add a switch in the same X section, off by default and visible only with a saved Bearer token. Define a new `x-api:probe` case.
  - **Check** With a token and the switch off, verify through oEmbed and observe zero spend. With it on, verify one answer through X and observe one post charged against the reader limits. Record the reason and measurements in [Fetchers](docs/architecture/fetchers.md) and update the key guide.

## The hosted product

Every item here **needs 8**. Items 22–24 can proceed while item 16 waits. Use `cloud.threadsift.app` and one Instance per customer with no shared tables. Apply the [hosted rules](roadmap.md#hosted-product-after-the-first-release).

- Items **25–31** also need **14, 15, 23 and 24**, including the waiting items. A follow-up date alone does not settle permission to store content.
- Items **25–30** also need **16** with a **build** decision. Rewrite each against the current code before implementation. Run the paid pilot last. Change the Chrome Web Store publisher declaration to trader before selling.

- [ ] 22. **Choose the seller.** **WAITING (owner).** Choose between the owner in Türkiye through a merchant of record and a partner's EU business through its own payment account.
  - **Check** Record the seller and decision date here.

- [ ] 23. **Record the legal review.** **Needs 22.** Use the seller's country and the source-checked review of 2026-11-25 in the private requests folder. The owner has no lawyer available. Treat the model's research as product guidance and take the cautious choice where uncertain.
  - Review all eight questions for the seller.
    1. Under GDPR Article 2(2)(c) and Recital 18, is the host a processor or controller for other people's posts in a household library?
    2. Under GDPR Article 27, does a non-EU seller offering subscriptions need an EU representative? Does the occasional-processing exception apply?
    3. Is a private library hosting under Digital Services Act Article 3(g)(iii)? Check Articles 11–14 and 16–18, microenterprise duties and Article 13 representation.
    4. Under Law No. 6698 Article 9(4), which foreign transfer safeguard covers the host, each AI vendor and the payment company? Check the five-business-day filing deadline and the VERBIS exemption in Board decision 2025/1572.
    5. Does Law No. 5651 Article 5 require hosting notification and traffic logs?
    6. Check EU Directive 2011/83/EU on 14-day withdrawal and the withdrawal button. Check Türkiye's Law No. 6502 Article 52 on cancellation at any time and refunds for unused time within 15 days.
    7. What does the [contributor agreement](CLA.md) public-benefit clause bind? May hosted code remain unpublished?
    8. Does 17 U.S.C. 512(c) cover content fetched at a user's request? Can a seller in Türkiye register an agent?
  - Check four X questions against [X developer terms](docs/architecture/decisions-and-evidence.md#x-developer-terms) and the [Developer Policy](https://docs.x.com/developer-terms/policy).
    1. How does the 24-hour deadline after a change or deletion request apply to threads, Digests and Topic overviews?
    2. When does pay-per-use require Enterprise access?
    3. Does a customer's own Grok Bot change who is bound?
    4. Must the service look up a post before display?
  - **Check** Record dated answers, sources, confidence and cautious choices in [Decisions and evidence](docs/architecture/decisions-and-evidence.md). Explicitly identify any unanswered seller question. For every required contract, registration or document outside item 29, add and name a prerequisite item before the pilot.

- [ ] 24. **Get payment approval.** **Needs 22.** **WAITING (owner, then payment company).** Explain content storage and transfer to AI vendors.
  - WAITS: Since 2026-11-25 the owner has held the Paddle draft in the private requests folder until this stage.
  - For Türkiye apply to Paddle first, then [Polar](https://polar.sh/docs/merchant-of-record/supported-countries) if refused. Verify current eligibility and fees. For an EU business use its own payment account.
  - **Check** Record the sent date and dated written approval of both the product and bank payouts in the seller's country in [Decisions and evidence](docs/architecture/decisions-and-evidence.md). For Türkiye keep the accountant's invoice and tax advice in private notes. Record only its existence publicly.

- [ ] 25. **Provision isolated Instances.** Give each customer a database, file store, secrets and address. Choose separate or shared Workers using [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), item 23's storage rules and measured cost for 100 Instances. Record the decision.
  - **Check** Create two Instances by command. Both answer `/api/session` on their own addresses. The first Instance's session and agent token get 401 from the second. Its image is inaccessible through the second. Update both to a new release with one command, run migrations and retain their Items. Delete the first by command and verify its database and file store are gone while the second still answers.

- [ ] 26. **Cap hosted usage.** **Needs 25.** **Screen** Settings. Cap monthly AI tasks including retries and cap stored bytes for owner sessions and agent tokens. The Daily budget alone misses work that adds no Item. Give each cap a refusal code and reset information. Disable trusted container [fetcher plug-ins](docs/architecture/fetchers.md) on hosted Instances.
  - **Check** With a spent cap an owner Paste gets the correct refusal and starts no AI task. Count weekly Proposals and Topic overviews. Refuse plug-ins and show usage against both caps.

- [ ] 27. **Register hosted customers and recover access.** **Needs 25 and 18.** **Screen** Registration. Allow owner-key replacement through a passkey or a code sent to the customer's email. Define the purpose, retention and deletion of each personal field for item 29.
  - **Check** Registration opens an empty Instance. Recover a key without operator help. Account deletion removes the Instance and email address. Self-hosted builds retain setup and both reset methods with no registration or email request.

- [ ] 28. **Remove content withdrawn at its source.** The owner drops this item only if neither Reddit nor X permits stored threads. Cite the answers from items 14, 15 and 23. Otherwise retain X removal and extend it to Reddit and other Sources where storage is permitted.
  - **Check** After source removal the content disappears from storage and the Vault mirror. No Related Item names it. Each affected Topic with remaining Items receives a clean overview revision with a Provider, or loses its overview without one.

- [ ] 29. **Publish terms, privacy and reporting.** **Needs 27.** **Screen** New pages and form. Use item 23's answers and sources. Obtain the owner's approval of each text before publication. Publish before the first payment. The owner signs the contracts and completes registrations before the first payment.
  - Cover service scope, permitted content, AI limits, subscriptions, cancellation, refunds, suspension, Export and deletion. Explain personal data, recipients, purposes, foreign transfers and rights. In Türkiye keep the notice separate from consent under Law No. 6698 Article 10.
  - Provide authority and user contacts and public illegal-content reporting with reasoned answers under Digital Services Act Articles 11, 12, 16 and 17. Arrange required EU representatives and, if applicable, [US Copyright Office registration](https://www.copyright.gov/about/fees.html).
  - **Check** Registration links to `https://cloud.threadsift.app/terms` and `https://cloud.threadsift.app/privacy`. Both return 200. Verify a report reaches the owner and receives a reasoned reply. Match all actual data recipients against the notice. Record contract and registration dates privately.

- [ ] 30. **Manage subscriptions.** **Needs 25 and 27.** A first payment creates the Instance. Failed renewal or cancellation suspends it. State the delay before deleting the Instance and backups. Make cancellation as easy as purchase and refund unused fees as local law requires.
  - **Check** In payment test mode verify purchase, suspension and timed deletion. Suspended customers can sign in and download an Export but cannot save. Deliver a payment event twice and verify one Instance. Reject an invalid signature without changing state.

- [ ] 31. **Run a paid pilot and set the price.** **WAITING (owner).** **Needs 25–30 and every prerequisite added by item 23.** Invite customers for a stated period at a test price with their own Providers.
  - **Check** Measure hosting cost, stored bytes, AI tasks, support time and refunds per customer. The owner sets the price. Record costs and the resulting price in [Decisions and evidence](docs/architecture/decisions-and-evidence.md#the-hosted-product). Update the hosted rules below and successfully restore one customer's Instance from backup.

### Hosted product (after the first release)

- Offer API keys, OpenRouter Connect and the customer's own Grok Bot. Exclude OpenAI-compatible URLs, server CLI logins, Workers AI and [Claude plan login](docs/architecture/decisions-and-evidence.md#ai-providers). Require vendor permission for Sign in with ChatGPT and xAI plan login.
- Keep Reddit Items Link-only until written permission covers paid use. Exclude Extension threads, archive fill and connected accounts.
- Keep X Items Link-only pending the [unanswered X questions](docs/architecture/decisions-and-evidence.md#x-developer-terms) in item 23.
- Price is undecided until the pilot.

## Later ideas

Only the owner can promote an idea to a numbered item with a Check.

- Keep one Style: the owner picks it, and the other Styles go. Then Tailwind CSS can take over more of the hand-written CSS, because one Style needs no layout rules by `data-style`.
- Desktop and mobile apps.
- Grok Bot plugin catalog listing once the submission route is known. Requires OAuth on the MCP endpoint.
- Native Raindrop, Pocket and Karakeep export imports.
- Two-way Obsidian sync.
- Vault mirror support for Git hosts beyond GitHub.
- Give all writes to the `items` table one owner so features can share the rules for derived data.
- Give the Restore status reads in Settings one owner above the Backup section. It orders every read of the status, including the one after a refused Export, retires an older reconciliation when a newer control starts, follows a run after a lost answer to a Start, a Resume or a Cancel, and moves the tab to the new library through a session change ([Open items and unverified claims](docs/architecture/open-items-and-unverified-claims.md#restore)).

## How the list is run

The owner chooses the orchestrator's model. The orchestrator plans with the owner, assigns work, verifies it, starts reviews and lands changes. It writes no item code. Keep agent names, worktrees, briefs and report paths in a checklist outside the repository.

The owner set the roles, launch commands, approvals, layout checks, failure rules and roadmap review policy. Change other procedures only when a run shows a better way.

### Assign one item

1. Follow [Pick the next item](roadmap.md#pick-the-next-item). Use one implementer per item and work on one item at a time. If only landing or the [X proof](docs/architecture/decisions-and-evidence.md#the-daily-check-of-stored-x-posts) remains, independent work may start subject to owner approvals. Leave the waiting files alone. The orchestrator resolves overlaps. The orchestrator rebases the branch on `main` before final checks. If the commit changes, return it to the implementer for fresh verification.
2. The owner decides whether to open an issue. Read it in full and ask the owner to resolve any disagreement with the item. Link it from the PR without a closing keyword. Leave Renovate's dashboard #5 open.
3. Create a worktree and write the implementer's brief under `/tmp`. Start a Claude Code session in its own herdr tab using the [implementer](.claude/agents/implementer.md) model and effort.

   `claude-tools agent start NAME --kind claude --cwd DIR --model claude-sonnet-5-5 --effort high --brief FILE`

Include these details in the brief. The launcher skips permission prompts.

- Supply the item and Check, issue, worktree, implementer steps, required skills, proof commands, orchestrator's herdr name and report path. Assign both target smokes to the implementer. Mark each Check criterion as assigned to the implementer or reserved for the orchestrator. Give the full [private docs path](AGENTS.md#data-and-private-values). The private requests folder there holds research, correspondence and launch facts.
- Limit changes to the agreed behaviour and its docs. Stop for other behaviour or any design system value change. The orchestrator settles these with the owner. Name only the Finish list's [comment-sicko](.claude/agents/comment-sicko.md) and subagents required by the item's workflows.
- Apply [Spending](AGENTS.md#spending) and [Data and private values](AGENTS.md#data-and-private-values). Write only in the worktree, `/tmp` and check caches. Commit only on this branch. Never push, tag, move another branch, land, close issues or perform owner-gated actions.
- Only the orchestrator runs the owner's Bot, saves private notes and makes agent-initiated X API reads for probes, seeding and proofs, including `x-api:probe`. Run these manually outside automated checks. Define any missing probe the item requires.

### Build and report

- For a question send `NEED` through herdr and wait. The orchestrator replies from code, docs and issues or asks the owner about unresolved product decisions. Record both prompts. Otherwise follow the implementer's stop rules.
- Save the report and logs under `/tmp`. Include the lint result, evidence for each Check criterion and any blockers. Send `DONE` with the report path.
- For each verification command after commit, log the commit SHA, working directory, command, inputs, tool versions, lockfile hash and start time. For a browser smoke also log its duration and the 1-minute load average just before and after it, and what kind of work of another task raised the load ([Deadline](docs/testing.md#browser-smoke)). Capture the output and end with `exit N`. Check that the commit stays the same and `git status --porcelain` stays empty before and after the run. Record both checks. Omit secrets.
- The orchestrator monitors all agents with `claude-tools agent watch`. If a turn ends or blocks without a report, read the tab and prompt for it. Restart a vanished agent with the same brief.

### Verify and land

1. Check the pre-commit decisions in the report. Match each verification result to the clean commit, command, inputs and environment under review. Accept a complete log ending in `exit 0` only when all match and the output proves the criterion. Run missing, incomplete or stale checks and those [reserved for the orchestrator](roadmap.md#assign-one-item). Diagnose failures and rerun the failed checks. If the revision or environment is uncertain, repeat the full gate, both target smokes and the Check. Read back actions that cannot be repeated. Push the branch and open the PR only after every required local check passes.
2. As soon as the PR opens, start one independent Codex reviewer in its own herdr tab in a detached worktree at the reviewed commit. The hosted gate runs in parallel.

   `claude-tools agent start NAME --kind codex --cwd DIR --model gpt-6.2-sol --effort medium --brief FILE`

   Include base and head, PR if any, item and Check, report and proof for this head, [Review steps 2–4](docs/agents/changing-code.md#review) with comment-sicko for step 3, orchestrator's herdr name and report path. Write only the report and scratch files under `/tmp`. After `DONE` with the path, stop the reviewer and remove its worktree.
3. If the review finds issues, return them to the same implementer. Compare fixes with `git range-diff`. A new commit or rebase invalidates the previous results. Have the implementer verify the final commit and check the new evidence as in step 1. After two unsuccessful fix rounds for the same cause, record `FAILED:`, keep the branch and worktree and report at the next stop.
4. Squash merge after required checks and [owner approvals](roadmap.md#what-waits-for-the-owners-yes). Run checks requiring the landed or deployed system immediately. Record `WAITS:` for scheduled runs until they fire.
5. [Tick separately](roadmap.md#update-the-roadmap) once every part passes. Read back issue comments, relations and state before closing the issue.

### What waits for the owner's yes

Announce each action in one line. The orchestrator waits for approval before proceeding.

- Land a PR containing a migration.
- Tag the candidate or `v1.0.0`.
- Upload to a store or post in the owner's name.
- Delete a cloud resource or repository.
- Take total X API spend above the owner's estimate of 20 USD. Count probes, seeding, candidate reads and scheduled checks on proof Instances. The daily check proofs spent 0.23 USD on 2026-12-06. The owner decided on 2026-12-09 to keep the OAuth 1.0a user token used for the test posts active.
- Add or change anything on the [owner's Bot](AGENTS.md#grok-bot).

**Screens need separate approval.** No screen change lands before the owner approves its screenshots. Name each changed app, Extension or landing page screen under **Screen**. Follow Screens and browser code and Interface text in [Changing code](docs/agents/changing-code.md). After verification and review, leave the PR open and send the owner a screenshot folder covering every Theme at 360 and 1680 px. Add synthetic Items for states missing from the smoke data. Send changes to the same implementer and seek approval again. Start no other screen item while waiting. Independent work without screens can continue.

Run the [layout shift sweep](docs/testing.md#layout-shift-sweep) only on request. Compare changed screens against the base as that guide specifies. Report missing screens and send new shifts back as findings.

### Update the roadmap

Record status under the open checkbox. Resume from the top when a blocker clears.

| Status | Record and next action |
| --- | --- |
| `WAITS:` | What ends the wait, since when and the PR if open. |
| `NOT RUN:` | The error preventing a check. Retry when the cause clears. |
| `FAILED:` | Error and evidence path. Retry only when the owner or a later change removes the cause, including a named blocking item being ticked. |
| `DROPPED:` | Owner decision, reason and date. Count as met for dependencies. |
| `[x]` | Passed Check and evidence. Keep until the owner requests cleanup. |

Report when an approval is due. Stop immediately for a shared failure such as a broken gate, broken `main` or live outage. Otherwise stop when nothing can start or the list is done. Give ticked and open counts, every wait and what ends it, failures with errors and checks that did not run. Between stops reply to a finished implementer with counts only.

Every roadmap commit, including a status change or tick, gets one independent review before landing. Commit the tick separately. Name the saved Check output path in the commit message so the reviewer can verify it.

Number items by position from 1, including waiting items. When adding, moving or removing items, update every reference here and in open issue bodies. Include `renumber` in the commit subject and the old-to-new table in its body.

To trace a number, start with `git log --grep "number the items" -- roadmap.md` and apply the tables in `git log --reverse --grep renumber -- roadmap.md` in order. Read earlier Check records with `git show e9f1b5c2:roadmap.md`, `git show ab47212d:roadmap.md` or `git show ab355904:roadmap.md`. The owner retires this file at hosted release or earlier.
