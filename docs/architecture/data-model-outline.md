# Data model outline

The Drizzle schema lists every column, index and constraint. This page holds what the schema cannot say: the reasons behind its rules, the hazards of changing them, and what is not built.

## Conventions

- A limit here with no source named is our choice.

## Tables

### Items and their content

- The unique index `items_id_source` on `(id, source)` looks redundant next to the primary key. Keep it. SQLite accepts a composite foreign key only onto a unique index on exactly its parent columns, and `threads` and `thread_comments` reference `(id, source)`. Without the index, every thread insert fails with `foreign key mismatch`.
- `threads.x_api_read` marks a thread the X API reader stored, and no Provider check reads it. The Export keeps it as the origin of the thread, so a hold that returns can name these Items without a backfill.
- `x_posts` holds one row for an X Item's post, for each post of its Quote chain and for each follow-up of its Author thread that the post text holds. `start` and `length` are the passage the post takes in `items.post_text`, in code points, so `node:sqlite`, D1 and a browser agree on text with emoji. The passage of a quoted post holds the posts that one quotes. The rows describe the text the Item holds now and follow no generation: a publish replaces them. A row with no `start` or no `length` is a post whose place is not known ([Open items and unverified claims](open-items-and-unverified-claims.md)). The list's `excerpt`, the Reader's byline of a quoted post and the Daily check read the rows and never look for a post in the text, because an author can type a line of the same shape. Where the post text holds the line that says quoted posts were not saved in place of the Quote chain, no row marks it, so the `excerpt` stops at the end of the post's own row when that line stands right after it and no stored post starts there. `x_posts` is not a part of an Item's revision, because every write of its rows comes with a write of the Item or its thread, which moves the revision.
- `digest_x_posts` holds the ids of the X posts that an Item's Digest was made from and that the Item no longer stores, so the Daily check still asks X about them ([Decisions and evidence](decisions-and-evidence.md#the-daily-check-of-stored-x-posts)). The ids go when the Digest is replaced or removed and when the Item is deleted. The rule can keep an id the Digest never read: a post that a read added after the Digest was made and a later read left out. That costs one new Digest when X reports the post gone. The table is not a part of an Item's revision, for the reason `x_posts` is not.
- `x_authors.picture_media_id` points at the picture whatever its outcome, and the Reader builds the picture's route only when that row is `stored`, so a picture that failed or whose file is gone shows no picture and the Reader never holds a route to a file. `media.item_id` and `media.role` are read with the reference, because a zip can name a row of another Item. Deleting the `media` row sets the reference to null. Two authors of one Item whose pictures have the same address point at one `media` row, so the Daily check deletes that row and its file only when no author the Item still shows points at it. Like `x_posts`, `x_authors` is not a part of an Item's revision, because its rows are written with the thread.
- `thread_comments.score` holds a Reddit comment's points or an X reply's likes, and the row's `source` says which. The comment node of the Item answer names the count `points` or `likes`, so a reader of the answer never has to ask the Item's Source.
- `thread_comments.by_author` says that the comment's author wrote the post the thread belongs to. The reader of a thread decides it once, when the comment is stored. Everything that asks the question reads that decision or applies the same rule (`isByAuthor`). A later change of handle therefore never moves a stored comment between the author and other people.

### Settings and integrations

- No route, log or Export returns `reddit_account`.

### Proposals and Pins

[Proposals](../wiki.md#proposals) in the library wiki owns their behaviour. These storage rules have reasons the schema does not show:

- `merge_runs.revision` is the guard token of the merge units, because the cursor can go back to 0.
- `merge_runs` references `proposals` with no `ON DELETE cascade`, for the reason the subject rows have none. A Proposal with a run is `accepted`, and nothing deletes an `accepted` Proposal.
- `merge_runs` is not in an Export, because a run is work in flight. A Restore sets an `accepted` Proposal that still has its subject row back to `open`, because its merge did not finish.
- `from_digest` and `into_digest` of `items_disagree_proposals`, and `low_digest` and `high_digest` of `disagreement_pins`, have no foreign key, because a new Digest replaces the Digest row of its Item.
- A subject row references `proposals` with no `ON DELETE cascade`, so deleting a `proposals` row that still has a subject row fails. A cascade in that direction would close a loop through the five `<table>_gone` triggers, and D1 refuses a statement whose trigger programs nest more than 10 levels (Trigger depth on D1 in [Decisions and evidence](decisions-and-evidence.md)). Code that removes a Proposal deletes its subject row. The triggers leave an `accepted` Proposal, which keeps the owner's decision after its subject row goes.

## Highlights

- A comment Highlight names the comment id at its Source, never the `thread_comments` row of one generation. So it survives a refresh, a re-paste and a new Digest.
- A Highlight quotes the projected text the owner reads, not the Markdown. A stored picture with empty alt text projects as the single character U+FFFC, never as its address. The address holds the fetch attempt, so a refresh of an unchanged Article stores the same picture under a new address, and a quote across the picture must not hold it.
- A Reader component that draws an element of the Markdown tree as another element must write a marker from the projection markers module. Without the marker, the DOM adapter projects different text from the Instance, or misses an element the projection skips.
- The selector follows the W3C Web Annotation [`TextQuoteSelector`](https://www.w3.org/TR/annotation-model/#text-quote-selector). Offsets are in code points, so a browser, `node:sqlite` and D1 agree on text with emoji.
- The Reader draws Highlights with `mark` elements, not the CSS Custom Highlight API. [Changing code](../agents/changing-code.md) asks for Baseline Widely available features, and that API is only Newly available.

## Media

- The source URL of a `media` row gets no Item URL normalization, because a query can choose the picture.
- `media.role` says whether a row is a `photo` of the Item or the `author-picture` of an X author. A picture is always an image (`media_picture_is_image`). `ITEM_IMAGES_MAX` counts photos only, and `X_AUTHOR_PICTURES_MAX` counts author pictures apart from them, because a picture that shared the count took a place from a photo of the post, whether it was stored or failed ([decisions](decisions-and-evidence.md)).
- `media.width` and `media.height` are hints that only reserve space. A wrong or missing hint costs a layout move, never a wrong picture. JPEG hints ignore EXIF rotation.
- Defuddle converts to Markdown only inside `Defuddle()`, so no separate converter exists to call on a cleaned DOM. The `defuddle/node` entry the app imports exports `Defuddle`, `DefuddleClass` and `default`, and no `createMarkdownContent`, although the type declarations of `defuddle/full` name one (defuddle 0.19.13, `node --input-type=module -e "console.log(Object.keys(await import('defuddle/node')))"`, 2026-12-08).
- The page reader, not the fetch job, finds the images in the Markdown. Parsing the 3.2 MB War and Peace text took 1,098 ms on the event loop (Node 26, 2026-11-09), and another Item's read then took 1,112 ms against a 1,000 ms bound.

## Showing images

- The Reader draws an `img` only for an image file route of the open Item, because its post text is untrusted Markdown. The list takes the image URL from a stored file key, so they need no such check.
- Not built: the prototype leaves a card without a picture when the picture is too dark or flat to read at card size. The app measures no pixels and draws every stored first image.

## The Note

- A Note holds at most 10,000 code points (`NOTE_MAX_CODE_POINTS`). That is at most 40,000 UTF-8 bytes, far under D1's 2,000,000 bytes per row ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). The 64 KiB request cap still holds a body of 10,000 control characters escaped as `\u00XX`.
- `exceedsNoteLimit` counts code points, as the Instance does, because a field's `maxLength` counts UTF-16 units.
- The Reader keys a Note draft in browser storage by the `database` value of `GET /api/session`. Browser storage belongs to the origin, and a new database at the same origin starts its ids at 1 again. A Restore gives the database a new value for the same reason, so an old draft cannot meet a restored Item with the same id. Sign out removes every browser entry kept per database that its tab can reach, because a draft is the owner's own text and the next person at the browser must not read it. A session that ends by expiry keeps them, so the owner finds a draft again after signing in. A sign-out that finishes after a new sign-in in the same tab keeps them too ([Addresses and history](web-app.md#addresses-and-history)). Sign out also removes the browser's record of the entered database, and a write of one of these entries needs that record to name the same database, so a tab that still shows a Note editor after another tab signed out writes no draft.
- The Reader keeps a Note draft in the session storage of its tab, so each tab owns its drafts, and a Reader in another tab that goes back to the saved Note cannot remove this tab's draft. Reloading the tab keeps the draft ([Window: sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage)). The cost: closing the tab drops it unless the browser restores the tab with its session storage, and an independently opened tab does not see it. A tab opened from another, or a duplicated tab, can start with a copy of its drafts, and changes in either tab then leave the other tab's drafts alone. A tab stores a draft only while the record of the entered database names that draft's library. It reads and removes one unless the record names another library or a sign-out, because a browser that refuses or fills local storage has no record and can still hold the draft in session storage. A draft that an earlier version kept in local storage is removed only after the tab stored it or holds the saved Note, and only if the entry still holds the text it read. Web Storage has no atomic compare-and-delete across tabs ([Web storage](https://html.spec.whatwg.org/multipage/webstorage.html)), so a tab still running the earlier version can write the entry between that check and the removal and lose that write.

## Item identity

- A GitHub repository-root link lower-cases the owner and the repository, because GitHub documents `owner` and `repo` as case-insensitive ([Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository)). A deep link keeps its pasted case.
- A change to a `parseLink` rule leaves the duplicates it creates in place. Paste, Import and the `url` filter take the Item at the current normalized address. When no Item holds it, they take the oldest Item whose stored spelling normalizes to it. The duplicates keep their own Reader, Note and Highlights.
- Not built: merging two Items, or two copies of a library. A merge must repoint the aliases, Highlights, Note and media of the Item it removes.

## Short-link aliases

- A refresh through an alias fetches the alias's stored `address`, never the short link. A short link that now points elsewhere then cannot bring other content into the Item, and a dead short link still reaches its Item. The fetch does not use the Item's `normalized_url` either, because it drops the `www.` and tracking parameters that the site may need.
- An alias never moves one Item's content to another Item.
- An Item whose key is a short link or a Reddit share link was saved as pasted, for one of two reasons. Either the resolution failed, or the short-link host answered 200 with a page of its own and no zero-delay refresh, such as a preview or a warning page. In the second case the Item holds that page as fetched content and its alias names the short link itself, so the alias answers every later Paste and the link is not resolved again.
- The Paste that resolves the link gives an Item under such a key the address it reached, unless another Item already holds the address. The rule tests `fetched_at` as well as the key, so an Item under such a key that holds fetched content stays as it is and the resolved address becomes a new Item.
- An Import that promotes or finds an Item through an alias queues no fetch, because a fetch costs a Digest call. One Item is the exception: a promoted Item that was never read gets its first read at the address the link resolved to, because the read that was queued at the unresolved link closes with the promotion.
- An `old.reddit.com` share link answers a redirect to Reddit's login page, and `reddit.com/s/<code>` without a community answers 200 with no redirect. So only `/r/<community>/s/<code>` on `reddit.com` counts as a share link.

## The import cursor

- A batch without `import.previous` writes the cursor with no guard, so a late batch can move the cursor back. The Threadsift bot uses that form for `x-bookmarks` and `x-bookmarks-all`.
- Import saves with `existing: "keep"`, because refreshing every link the library holds would cost one model call per link.
- The Threadsift bot's bookmark window is not an Import cursor. It is one row of `bookmark_window`. The CHECK `bookmark_window_pages` holds the characters, the separators, the count of pages and the length. `BookmarkWindowSchema` also holds the length of a post id and the number of ids in a page, which the CHECK leaves out because D1 caps a GLOB pattern at 50 bytes. Every writer parses the window with that schema, so a route has no other answer to give than the window or 404. The route keeps the path `/api/imports/x-bookmarks-marker` and the `name` in its answer, because an installed bot script calls that path until it updates itself. `ImportNameSchema` refuses the name, so no batch writes a cursor under it.

### Limit of 100 links

The number is our choice, not a platform limit. The counts below justify it against the paid-plan limits: 10,000 subrequests per invocation by default, which `limits.subrequests` raises for the Export download ([Limit of the download on the Worker](export-backup-and-restore.md#limit-of-the-download-on-the-worker)) and which count `fetch` calls, each hop of a redirect chain, and requests to D1 and other Cloudflare services ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), and 1,000 queries per invocation, where one `db.batch()` call counts as one query however many statements it holds ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)).

Measured on 2026-11-11 on the Worker (`wrangler dev --local`, with a wrapper that counts `env.DB.prepare` and `batch` calls, `fetch` calls and `env.JOBS.sendBatch` calls inside one request), one call of 100 links with an agent token:

| Call | D1 executions | D1 batches | D1 queries | Statements in batches | Redirect fetches | Queue sends |
|---|---|---|---|---|---|---|
| 100 new X, article and Reddit links | 253 | 116 | 369 | 774 | 0 | 100 |
| The same call again, all known | 402 | 100 | 502 | 700 | 0 | 0 |
| 100 new short links of one real shortener, each reaching its own address | 302 | 100 | 402 | 800 | 200 | 100 |
| The same call again, all known | 502 | 100 | 602 | 700 | 0 | 0 |

A new link costs about 4 D1 queries and one queue send, and a short link adds 2 fetches here. The call stays under 1,000 D1 queries and uses 702 subrequests at most (402 D1 queries, 200 fetches and 100 queue sends), against 10,000. A call that saves the import cursor adds up to 2 D1 queries. A short link can take up to 20 redirect hops, which is 21 fetches, so 2,100 fetches for 100 links and 2,602 subrequests in all, still under 10,000. A known link costs 5 to 6 D1 queries, because the guarded batch fails and the Item is read again. The container has none of these limits. The Free plan allows 50 subrequests per invocation and does not fit a call of this size.

## Catalog keys

- `catalogKey` runs in JavaScript on both targets, because SQLite has no case folding.
- Folding `İ` (U+0130) gives `i` and U+0307 (`CaseFolding.txt`, status F), and the key drops that dot, so `İ`, `I` and `i` give one key. Dotless `ı` has no entry in the C and F statuses, so it stays apart from `i`, and every other accent stays too: `café` and `cafe` are different keys. The key does not use Turkic folding (status T), because it would split `Istanbul` from `istanbul`, and it uses no locale. The key drops a whole run of U+0307, because the key of a key must be the same key.
- A key can reach `CATALOG_KEY_MAX` (4,320) UTF-16 units. Percent-encoded in a request line, such a key can pass a server's request-line limit before the route sees it. That limit is not measured.
- A Digest may not hold a control character or a lone surrogate in a Topic name, a Tag name, a title or a Summary. JSON writes each of them as 6 bytes, where any other UTF-16 unit costs at most 3, so the rule keeps a Topic overview input under `AI_INPUT_BYTES`.
- A name stored before that rule is never rewritten. It is read as stored, with its key, its Pins and its merged keys, and a Restore accepts a title and a Summary stored before the rule (`STORED_TEXT`).
- A Topic or Tag name loses its default-ignorable and its unassigned code points (`\p{Cn}`) when a Digest names it. Unicode's [stability policy](https://www.unicode.org/policies/stability_policy.html) keeps the NFKC form (Normalization Stability) and the case folding of NFKC (Case Folding Stability) of a string that holds only assigned characters equal in every later version, so such a name keeps its key through a Unicode release. A string with an unassigned code point carries no such promise: the next release can assign it a decomposition or a folding. The check is `pnpm run check:unicode`, which fails when Node's Unicode version is newer than the table's `CASE_FOLDING_UNICODE_VERSION`. It reads Node's version only. The ICU of `workerd` is compared with Node's by no check.
- The stored `key` is the key of the name, and each reader uses it as stored: the merge, the Pin and the Reader's Topic link (`digestTopicKey`) never derive it again. Restore refuses with `format` a Topic or Tag whose `key` differs from `catalogKey(name)`, and a merge Pin whose `from_key` differs from `catalogKey(from_name)`. Recomputing the key instead could collide with another Topic's key and would change the address of a Topic page.
- A new Unicode release changes keys only when someone runs `node tools/case-folding/build.ts` again.
- The folding table is generated, not a dependency. `unicode-case-folding` 1.1.2 matches Unicode 18.0.0 but states no Unicode version, so a dependency update could change every stored key. `@unicode/unicode-18.0.0` decodes its data with `node:zlib`, which the core and feature modules may not import. `fold-case` (last release 2014) and `@ar-nelson/foldcase` (2019) are not maintained (npm searched 2026-11-08). The generated table costs 7,741 bytes of source, and keys change only by a commit.

## Deleting an Item

- The delete batch queues the Item's Vault notes before it deletes the `items` row. The mirror queue has no Item foreign key, and the writer needs the old references to remove the files.
- Foreign keys are on in `node:sqlite` ([Node.js SQLite](https://nodejs.org/api/sqlite.html)) and in local D1 ([D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)). SQLite checks an immediate foreign key when the statement ends ([SQLite foreign keys](https://www.sqlite.org/foreignkeys.html)). So `digests.task_id` and `search_parts.highlight_id`, which reference with no action, do not block the cascade.
- On the container a request keeps running after its client disconnects. On Cloudflare the work of such a request may be canceled ([Workers limits, Duration](https://developers.cloudflare.com/workers/platform/limits/)). So a Delete that timed out in the browser may or may not have deleted the Item.
- `POST /api/items/{id}/delete` exists because of that, and `DELETE /api/items/{id}` stays for agent tokens and scripts. A page that got no answer can send the same request again, and a copy that lands late cannot delete an Item that the owner has kept or changed since. The batch that deletes checks four things in one guard, each by what the database holds at that moment: the library, the owner's session, the Item's `revision` and the deadline `notAfter`. Reading progress raises no revision, so reading in another tab does not stop a delete.
- An Item that is not there answers 200 with `gone`, not 404. A 404 then means one thing: this release of the Instance has no such route.
- The browser counts the deadline from `threadsift-now`, the time that every API answer carries, because the clock of a device can be wrong by hours. The `Date` header does not serve, because `wrangler dev` sends none. The Instance refuses a deadline more than 60 seconds ahead (`DELETE_BOUND_MS`), so a wrong estimate cannot leave a request that deletes much later.
- The deadline is as exact as the clocks of the Instance and of its database agree. If the Instance's clock is ahead by some seconds, a request can still delete for that many seconds after its deadline, up to a deadline 60 seconds ahead.
- A guarded delete can still take a short-link alias with the Item in two cases: a running Restore stored the alias after the owner pressed delete, or the previous release stored it while a deploy or a rollback ran. Neither raises the revision. The owner deleted that Item, and pasting the short link again saves it anew.
- A Restore that holds the library refuses no delete, by either route, because the hold is there to keep out new records ([While it runs](export-backup-and-restore.md#while-it-runs)). An edited zip that repeats an Item id leaves one gap: when the owner deletes the first of the two Items between two steps of the Restore, a later step adds the second under the same id and revision, and a repeat of that delete before its deadline deletes it too.
- The Summaries sent in a Related pick task stay in `ai_tasks.inputs` while the task waits for the Grok Bot's answer, even after the Items they describe are gone.
- A Topic overview job is about its Topic, and the three weekly model runs are about the whole library, so their jobs and AI tasks name no Item. Deleting an Item removes none of them, and the titles and Summaries in the `inputs` of an open Grok Bot task stay after the Items they describe are gone.
- The Daily check's withdrawal of an X post is the one write that takes the title and Summary of one Item out of the `inputs` and the `context` of those tasks ([AI tasks and Providers](ai-tasks-and-providers.md#the-task-row)).
