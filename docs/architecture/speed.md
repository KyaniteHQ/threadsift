# Speed

Code that looks odd here is often fast on purpose, and few tests notice speed, so a slower rewrite can pass every check. Before you change one of these, measure the old and the new code in turn, several runs each. Also measure with a delay added to each database call, because a local run hides the wait on D1.

`plan-guard.ts` asks SQLite for the plan of each statement with a nested `select` that a core test runs, and fails the test file when one reads a list or a table again for every row. `paged-reads.test.ts` reads two pages of every list in the API document, in every order the list offers, and refuses a page that sorts a whole table or an open range of it. It does not judge the filters of a list, so the Highlights page with a Source still goes through every Item, and it does not see a later page that counts the library again. Both judge plans and not time, and see only the statements that the tests run. `linear-text.test.ts` calls every exported function of the contract folder that takes one text, with long repetitive texts, and fails when twice the text takes three times as long. It also searches such texts with every regular expression literal of the server, the web app and the Extension; a trailing run such as `/-+$/` needs a lookbehind, `/(?<!-)-+$/`. It leaves out the Markdown projection, because `remark` itself is that slow: 12 KB of `- ` takes it several seconds.

`database-calls.test.ts` holds the number of database calls of the main actions, and `served-reads.test.ts` holds every GET route to the session and one batch. When a change needs one more, raise the number there, or name the route, and give the reason in the pull request.

## Rules

- A job on Cloudflare waits about 150 ms for each database call, so count calls and not statements: a batch is one call. Read many rows with one query, not one query for each Item.
- `node:sqlite` is synchronous and holds up every request while it works.
- Start independent reads together only where a timing run shows a gain. Reads started for a branch that may not need them made pages slower.

## Before you group, keep or overlap work

Reviews found these faults in speed changes, and no test did. Answer each one that applies in the pull request.

- Time: does each wait have a limit of its own, or can a slow neighbour spend it?
- Clock: does the whole group use one time, also across midnight UTC?
- Memory: what does a kept value hold on to at the largest input?
- Failure: when one member fails, waits or meets a rate limit, is it counted, and does it free its place?
- Repeats: can two spellings of one thing be asked for twice?
- Data: did you measure with pictures, long texts and 5,000 comments, and not only with short pages?

Then compare the answers, the stored rows and the files of the old and the new code on the same inputs. For a change to how inputs are grouped, use many random inputs, the empty and the largest included. Leave that comparison out of the commit.

## Lists, search and texts

- A list picks the ids of its page first and reads the card columns only for those. Otherwise a search builds every card of every match.
- The counts of the filters read `item_tags` without `items` when no filter needs it, and the Highlights page counts only the Items that hold an entry (`item-filters.ts`, `highlights-page.ts`).
- The columns of the two halves of the Highlights page have the same type, so the Note half gives `cast(null as text)` for the note on a Highlight. With a bare `null` SQLite reads and sorts every entry for each page, and `paged-reads.test.ts` does not see it.
- The candidates for Related Items are ranked and read in one statement (`similar-items.ts`). Two reads cost one more call and can pair an old rank with a new Digest.
- The filter by web address passes every stored spelling of the address, best first, to the statements of the list (`namedItem`), so an Item deleted after the lookup does not leave the list empty. It adds no call, except one for a YouTube video and for a page inside a GitHub repository, whose stored keys have to be read first.
- Whether a Digest covers a thread is decided once for each thread, not for each comment. A search counts Sources, Topics and Tags from one match. The Highlights page first counts the entries of each Item and then adds them up for each filter. Keep the `cross join` that puts `search_words` or `found` first: without it SQLite can start at the other table and run the search again for each row, which took 9 seconds on 10,000 Items.
- A search returns the text of a match with its page only up to 50,000 characters. `longBodies` reads the longer ones by their id in one more call, the best match first, and stops at 2 MB in total, so later results come without a line. Reading and cutting 2 MB took about 55 ms on Node, so such a page takes as long as one of 50 texts just below the first limit. SQLite cannot cut them, because it does not fold words as `search-terms.ts` does.
- An article's excerpt parses only the first paragraph, and `coverExcerptOfPair` keeps the newest results.
- Look at a text's length before counting its bytes (`isLongerThan`). Long threads meet several size limits for each comment.
- A library row off screen is not laid out or painted (`content-visibility` on `.it`). With 302 rows on a phone slowed 4 times, a change of the text size went from about 340 ms to about 75 ms. The Item closes on the same place of the list. The rule sits on the row and not on its `li`, because a Gallery row reaches past the `li` and would be cut.
- The search box waits before it asks, and a term matches at the start of a word only. The Worker finishes a read the browser gave up, and repeated broad matches blocked Node for 12 seconds on 4,000 Items.
- A reload of the library reads every loaded page again. Refreshing only the first page left stale, misordered and missing rows.

## Node database

- SQLite writes to a write-ahead log (`journal_mode = WAL`), with one sync a commit where the rollback journal needs several, and keeps 64 MiB of pages in memory. `synchronous` stays `FULL`: with `NORMAL` a power cut can lose the last answered writes (`database.ts` of the Node target). A stored file is synced with its folder before its row is written, for the same reason (`file-store.ts`); on one machine that took 0.3 to 0.7 ms more a file.
- The connection keeps prepared statements, but none that bound a large value, because SQLite holds on to the last values.
- Only jobs and the minute tick use `jobsDb`, which lets waiting requests run between two calls. Requests stay on `db`: with the pause in requests too, the job loop took a job that a caller had already claimed by hand.

## Jobs and saving links

- `dueIds` reads waiting and expired jobs apart, so the index gives the order. One condition with `or` sorts every due job to take one.
- The batch that closes a job also returns the jobs to start next.
- A batch of links saves new ones in guarded groups, together with the known and repeated ones between them, and answers a run of only known ones from one read (`batch-paste.ts`, `item-queue.ts`). The guard also checks that every known one still exists. After a refusal it saves link by link, so the answers and the point where it stops stay the same. One time counts for a whole group, or a group built across midnight counts for the wrong day.
- A page or a thread that comes with a link is answered from one read of the Item and its open jobs, inside the saving batch for a page (`item-save.ts`).
- Before a call opens its links, one batch reads what the library holds and claims the Waiting links among them. So a new link costs one more call than a known one, and a link that the library holds is never opened.
- A call opens 5 links at once, gives each 10 seconds and stops after 45. It makes at most `OPENING_REQUESTS` outside requests, because a Worker on Cloudflare's free plan may make 50. The links beyond that wait, and the minute tick opens them, 10 links and 20 requests at a time.
- The web app sends many links in batches of 20, one after the other.

## Export and Restore

- Export groups Items by the size of their texts. `fitting` stops at the first file that does not fit, because the callers take that many files from the front.
- Export and Restore touch each cell of each row, so the check of a row is one plain loop there and not a Zod schema for each cell (`export-pages.ts`, `export-record-line.ts`, `restore-lines.ts`, `restore-cells.ts`). `crc32` reads eight bytes at a time.
- Restore reads byte ranges of the zip, never the whole file for one step. One job does many steps, but a retry does one, so a step that always fails is still reported.
- A search step of a Restore checks its Items in small groups, each with its own guard, because D1 allows 100 bound parameters a statement.

## Web app

- The code that draws an Item's text loads together with the Reader (`lazy-pages.tsx`), not after the Item arrives. `useTextCode` says whether it is there, and until then the Reader draws itself as loading. Do not put it behind `use`, `lazy` or `Suspense`: once React has shown a placeholder, it holds the text back for 300 ms.
- `DetailAhead` asks for an Item when its link is pressed and keeps that read until the address leaves the Item, because a read that no screen watches is dropped. React also runs no `useEffect` before the animation of a page change ends, so the Reader would not see the answer until then. A state update in the first frame of the animation makes React run them; one before that frame skips the animation.
- A browser that entered a library before asks for the list and the look while the session check still runs, not after it (`opening-reads.ts`). The answers are kept under that library and dropped when the session names another one, so the page never draws a list before the session answer. A write in the same tab, a refusal and 20 seconds drop them too (`early-reads.ts`). A write in another tab during the session check does not, so the list can miss it until its next reload. The list request is built by the same functions as the one the page makes later: if the two addresses differ, the page asks twice and gains nothing.
- The Reader parses a text once (`MarkdownTree`). A change of its Highlights marks the parsed tree, and `markedTree` returns every part without a mark as the same object, so React draws only the blocks that changed. A step that changes the tree for a Highlight or the Cover therefore belongs in `marked`, not among the plugins.
- A text of 100,000 characters or more first draws its start and one frame later the whole text (`useStartFirst`). It draws the whole text at once when a place further down is the goal, or when the text holds link references, because their targets can stand at its end.

## Waits that keep their order

- `readJob` opens a Source only after it knows that there is no captured page, because opening an X post can already hand it to the bot.
- An Item's old content is read after its images are stored, or the reading is seconds old when the new text replaces it.
