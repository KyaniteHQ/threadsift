# Decisions and evidence

Why Threadsift is built this way, and the vendor facts behind it, where the code cannot show them. A choice about one area is in that area's doc.

## Product

- **Licence.** AGPL-3.0-only, so a rival hosted copy must publish its changes. Check licences with `pnpm licenses list --dev` as well as `--prod`, because the web assets ship the fonts of the Fontsource packages, which are development dependencies. No package lists the fonts in `design/system/fonts`; their licence is the file beside them. No check runs this for you.
- **Its own app.** Karakeep, Linkwarden, Shiori and Raindrop keep no comment thread as a tree, so a saved thread would become flat text.
- **An Export start during a Restore is refused, not queued.** Cancel empties the restored tables, so a queued Export would zip an empty library.
- **No crawler reads an Instance.** `/robots.txt` answers 404 on purpose: a crawler that robots.txt keeps out never reads the `noindex` header.

## Screens

The owner made these choices.

- The four Styles are a trial, and one stays in the end. No setting changes a Style's faces or its accent, because every added option multiplies into looks nobody has seen.
- Reading is a full page at every width: one address, one Back and one layout for each Style.
- Delete happens at once, with no question. Undo stands in the row of the Item and in a message, because a message alone is easy to miss and its action would exist nowhere else. There are no single-key shortcuts, because they clash with typing and with assistive software. There are no time estimates, because readers differ in speed. Lists and filters show no counts.
- An Item is new or opened, and nothing makes an opened Item new again. The app does not track how far the owner read.

## Numbers in addresses

Read a path id, a cursor id and a date through `CanonicalNumberTextSchema` and its date form. `Number()` accepts `0x10`, `1e3` and `+16`, so one record would have several addresses. A posted or saved date can be 0 or negative.

## AI Providers

- Never offer a Claude plan login on a hosted product: Anthropic forbids third parties to offer Claude.ai login or to route plan credentials.
- The Grok CLI is no X reader (owner's decision, no fallback). It reads X only through the account's X connector, which spends X API credit outside the Instance's limits.

## X developer terms

X staff answer on a forum they call not binding, and no channel gave a ruling. Where X has no answer, the hosted product and the public demo take the cautious choice, and the risk of a self-hosted Instance is its owner's.

- **Stored posts.** X asks for removal within 24 hours of a request from X or the author and sets no check interval. The Daily check and Check now are the chosen answer. When the limit does not pay for all stored posts, a check later than 24 hours is accepted (owner's decision, 2027-01-02), because the alternative was no check at all.
- **Hosted X Items are Link-only.** X has not said whether a deletion reaches a Digest made from the post, whether a shown post needs a fresh lookup, or when pay-per-use must become Enterprise.
- **The public demo shows only the owner's own X posts.** X's display rules bar the use of X content to promote a product without the author's permission.
- **Post text goes to the Provider** by the owner's decision. It rests on an X staff reply: a self-serve personal use needs no written approval when the app description names the step. So the description of the X developer app must name it. X has approved nothing for Threadsift. If X says no, Items read through the X API stop going to the Provider, in every AI task, because X counts derived works as X content.

## The Daily check of stored X posts

- The scheduled run uses X's batch compliance job, because it is the cheapest and the only one that reports edits. It reports a delete 40 to 75 minutes or more after it happens, with no known upper bound. Check now uses the plain lookup, which sees a delete at once and bills each post X still shows.
- X does not publish the job's price, so the Instance reserves `X_API_BATCH_ID_MICROS` for each id, an upper bound from a measured run, never 0.
- A run takes the next posts in id order, as many as the day's room pays for, and one part a day, also when X bills less than reserved. After a split by age the newer half follows the older one on the same day when the whole older half was checked and room is left. Without room it waits for the next day and reports no failure. Just before the list is sent, `notedNext` stores the first id left out under the id of X's job, in `scheduled_runs`. The next day starts at that id only when the run ended well. The note belongs to the job and not to the run, because a later try can take over a job that still has the list of the earlier one. `x_checks.cursor` stays for Check now only, because a constraint forbids it in the Daily check's row.
- A round that began goes on to its end, also when the room pays for all posts again. Otherwise a large list that fails each day and a smaller second try would check the same first part every day. So after a failed first try, a raised limit or a post saved while the list is sent again, the rest follows one day later. When no post is left from the noted id on, the run takes the first part instead.
- A run gives money back only when its job at X is over: finished, failed, gone or cancelled. In every other case the whole reservation stays counted, because X can still work on the list and bill it. When the part took the whole limit, that day gets no second try, and Settings and the library page say that no room is left.
- The checks also ask about an X Item that has no text but holds a Digest that a caller sent, because that Digest is about the post. Without an X API token no check runs, and such a Digest stays until the post is read or the Item is deleted.
- X allows one active compliance job for each developer app. An Instance adopts an active job only when it carries the Instance's own job name. A database file copied to a second host copies that name, so delete row 1 of `x_checks` in the copy.
- The Daily check and Check now apply results under one lease of 16 minutes. The time is not the guarantee: each guarded write names the lease row and the library identity, because a Restore can reuse Item ids and revisions.
- Count what a withdrawal removes in the batch that removes it. A count of the plan at the end of a tick is wrong as soon as a tick stops partway.
- When a post is gone, everything derived from it goes, copies sent to AI tasks and Highlights included. The note on a Highlight goes with it, because it says little without the passage. The Item's Note stays, because the owner wrote it about the whole Item. A gone quoted post, follow-up or Kept comment is cut out with no paid read. The Item's post-text Highlights that were already no longer found go too, because they can hold the gone words.
- The place of each post in the Markdown is stored (`x_posts`), never found by searching the text: an author can type a line shaped like a quoted-post header, and U+2028 and U+2029 make parser line numbers differ. When a stored place does not fit the text, a gone quoted post or follow-up clears the whole Item, its Highlights included, and fetches it again.
- A footnote or a link reference makes the projected text of the whole differ from the text of its parts. Then `heldOutside` finds each Highlight by the part of the Markdown that its words came from, never by looking for the words, because two posts can hold the same ones. A Highlight whose place cannot be proven stays, no longer found, and loses the text beside it. No later refresh or Restore looks for its words again. Its stored `hint` above 0 with no text beside it marks that state, which a saved Highlight never has: without text before it, its `hint` is 0.
- A Digest that holds 8 words in a row of a removed reply is made again, also when the reply was not a Kept comment (owner's decision, 2026-12-17). Words that the post or another reply still says do not count. So a paraphrase, or a shorter quotation, stays.
- `digest_x_posts` pairs an Item id with the X id of a quoted post or follow-up that a refresh left out while the Item had a Digest or a Highlight on its post text. The Item owns the pair, so losing the Digest when a Kept comment disappears leaves the pair for the next Daily check. Export and Restore keep it even without a Digest. A new Digest takes these rows along while the Item has a Highlight in its post text, because one that lost its place can hold their words. An edit of such a post counts only while the Digest is older than the text.
- After its removals the check looks up the deleted ids again and repeats until none is stored, because a refresh in between can turn a reply into a follow-up, or the reverse. After three passes it stops and the next tick goes on. Quoted posts and follow-ups go before replies. A cut drops every withdrawn id, including a post that reappeared, and keeps the other ids. Removing the Item, withdrawing its whole text or replacing it with Pasted text clears all its pairs.
- A photo that was not saved has only the words `A photo was not saved.` in the text and a row in `media` with its address. Nothing proves which words belong to which row: an author can type them, and two posts can show the same photo. So a cut with these words takes every such row of the Item, also one of a post that stays, and the app shows these rows nowhere.
- One invocation applies withdrawals without a bound, by the owner's wish.

## What the X API counter counts

The counter never counts less than X can bill. A 4xx counts 0. A 5xx, a cut or unanswered request and a 200 with an unknown body keep the reserved worst case.

A full-archive search sends `start_time` set to the post's own time, because X otherwise returns only the last 30 days.

## Trigger depth on D1

D1 refuses a statement whose triggers nest deeper than 10, counted when it compiles the statement. `node:sqlite` does not refuse it, so container tests stay green. When you add a trigger or a cascade to a table that the delete of an Item, Tag, Topic or Highlight reaches, run those deletes on local D1.

## Item revision

Triggers raise the revision of an Item, so no writer can forget it. It lives in a table of its own, so a change does not rewrite a large `items` row. Opening an Item must not raise it, or the Reader reads the Item again right after it opened.

## Markdown and HTML limits

- The `bytes` of the Worker's `HTML_LIMITS` protect the 128 MB of an isolate, a limit that `cf dev` does not enforce. Text-heavy pages just above the cap reached 194 MiB, so measure before you raise it.
- Below that cap the shape of the markup decides. On Cloudflare (2026-12-26) pages of 921,000 bytes with 29,000 to 205,000 `<` passed, but one with 85,000 stood at 248 MiB when it ended, and one of 184,000 `<br>` was stopped with `exceededMemory` at each attempt. So the Worker reads no article from a page of more than 60,000 `<`, the bound under which every measured shape has room.
- The time to read a page grows with the depths of all its elements added up (`totalDepth`), and with the square of its pictures when they stand side by side. 68 long public pages, 50 of them from Wikipedia, reached a sum of 426,249, and the longest discussion 1,050,405 with 2,513 spacer pictures. In the container a page has a thread of its own, so its bounds lie above these: made-up pages at the bounds took 11 to 24 seconds on a fast, busy machine, and a read may take 120. On the Worker a page holds the only thread, so its bounds are lower and some long pages stay without text there.
- The text in a nested table is read once more for each table around it. `MAX_ARTICLE_TABLE_REREADS` bounds that by the size of the page on both targets, because 850 KB inside 40 tables needed more memory than a Worker has.
- Markdown gives every row of a table the cells of its widest row, so a page of 69 KB with one wide row above 5,000 short ones became 75 MB of text. `MAX_ARTICLE_MISSING_CELLS` bounds the cells to fill, a million for a page. The 68 pages above need 481 at most.
- A page that is too large to read gives only its title (`unread`). An Item that was read before keeps its text, author and Highlights, and its `fetch` says `too-large`. The same holds for a page whose text is over the size that Restore takes.
- A page that is not the article does not replace an article that an Item holds. A server can answer 200 with a sign-in page or a robot check, so the status does not tell. `page-look.ts` decides by the title of a short page and by a few phrases, and the Extension uses the same rule before it sends a page. The Item keeps its title, text, pictures, Highlights and Digest, and `fetch` names the reason (`no-text`, `wall`), which the row and the Reader show.
- A page with less than half of the saved letters is kept out too (`shorter`). No rule can tell a real cut from a teaser, so the owner decides with **Use the new text**, which reads the link again. During that read only the size rule is off. A short page that the Extension or a script sent gives `sent-shorter`, which offers no such button: the Instance would read the link itself and could store less than what was sent.
- When the text file of an Item is gone from storage, no saved text can be compared, so the next read that finds text is stored.
- A picture that can't be loaded again keeps the stored file and row. Only a refusal of its address, or a new version of the article without it, removes it.
- One Worker isolate runs several jobs on one thread, and reading a page near the cap holds that thread for seconds. So the 8 seconds of a hop in `fetch-guard.ts` are 32 short waits, not one timer: a held thread uses up one wait. With one timer, 5 of 20 such pages saved together failed as `timeout` on Cloudflare, although their answer was there.
- The stock GFM autolink rule takes quadratic time: 26 seconds for a 1 MB paragraph of short lines. `DATA_RUN` and `DELIMITER_OVERFLOW` guard against it, and the owner chose their cap of 20,000. Lines of escapes after a lone `[` stay quadratic.
- `DATA_RUN` copies where micromark's `initializeText` ends a token. Compare the two after a micromark update, because no test notices a difference.
- The Reader's `PostText` and `projectText` must agree or Highlight quotes stop matching. Both use `GFM_PLUGINS`. Only for plain paragraphs with single spaces can `projectText` skip the parser and join the paragraphs with `BLOCK_BREAK`.
- Do not move linkedom to htmlparser2 11: that version ends a comment at `<!--!>`, so hidden text would be saved.

## Worker: ports and app built for each request

Build the ports for each request, never once for each isolate. Cloudflare reuses an isolate after a deploy that changes only bindings, so a cached port keeps the old `env`. The owner accepts up to 5 ms of CPU for this.

## Proven on a real Worker

On a test install with invented data, 2026-12-26:

- A Restore brought back 80 Items with post texts of 1, 4 and 2 MB and threads whose Kept comments hold 2.4 and 3.2 MB. Every Item and every search answered as before.
- An Export that ran while Notes were written, Items marked, pasted and deleted held each change made before it finished. Its Restore gave the same library.
- Word searches from the first seconds of a new deploy, during four Tag merges and after them, gave the same Items.
- No key followed a redirect of any status, to the same host or another. The Worker's logs held no key, no bot address and no text of a failed answer.
- Fifteen pages of 540,000 and 921,000 bytes saved almost together were all read, and their isolates stood at up to 229 MiB. That is close to the 250 MiB where Cloudflare stopped a run, so measure again before you raise the byte or tag limit.
- A rollback to an older version with the same migrations kept reading and writing, and opened the saved secrets. Going forward again kept everything too.
- The [removal steps](../guides/install-with-an-agent.md#remove-an-install) also worked with files in the bucket (23 files).

## Worker startup

The entry imports the handlers only when the first event arrives, and the Cloudflare Vite plugin keeps each such import in a file of its own, so a start compiles little. A static import of the handlers made a local start about 180 ms slower (12 starts each, 25 December 2026). No check refuses a static import of a value in the entry or measures the startup time. Cloudflare refuses an upload that starts too slowly, and the deploy uploads after it has applied the live migrations. `pnpm run build:worker` must not reach Cloudflare or need a token.

## Worker migrations

The Worker applies the migrations of its own build before the first request, job or tick of each isolate, as the container does at its start. So an Instance works after any deploy, one through the Deploy to Cloudflare button included, which runs no migration. A new isolate pays one short query for it. The ledger is the table `d1_migrations` of `cf d1 migrations apply`, so both can be used. The live deploy still migrates first, because its rollback must know the time of the last migration.

## Browser traps

- Every control in the Reader bar needs `scroll-margin-block-end`. Without it, focusing one scrolls the Reader by half its height and loses the place in the text. A Playwright click also scrolls its target first.
- `beforeunload` does not prove that the page left: a navigation that ends in a 204, Stop or an abort fires only that event.

## UI notes tool

The Agentation toolbar is under PolyForm Shield, which conflicts with the AGPL, so it stays out of the web build, the container image and the Worker. It runs only on the launcher's dev server, because the app's Content-Security-Policy blocks its styles in a build. Keep `copyToClipboard` at its default: set to `false`, the button shows success and copies nothing.

## Dependencies

- The GitHub token link asks for 365 days, because GitHub refuses 366.
- `projectScopedOptionalPeers` keeps the Extension's `eslint` and `jiti` peers out of the root tools' resolution.
- The `overrides` name exact parent versions. After a parent moves, run `pnpm why -r` and remove an override that matches nothing.
