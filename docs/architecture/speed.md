# Speed

Code that looks odd here is often fast on purpose, and few tests notice speed, so a slower rewrite can pass every check. Before you change one of these, measure the old and the new code in turn, several runs each. Also measure with a delay added to each database call, because a local run hides the wait on D1.

`plan-guard.ts` asks SQLite for the plan of each statement with a nested `select` that a core test runs, and fails the test file when one reads a list or a table again for every row. `paged-reads.test.ts` reads two pages of every list in the API document, in every order the list offers, and refuses a page that sorts a whole table or an open range of it. It does not judge the filters of a list, so the Highlights page with a Source still goes through every Item, and it does not see a later page that counts the library again. Both judge plans and not time, and see only the statements that the tests run. `linear-text.test.ts` calls every exported function of the contract folder that takes one text, with long repetitive texts, and fails when twice the text takes three times as long. It also searches such texts with every regular expression literal of the server, the web app and the Extension; a trailing run such as `/-+$/` needs a lookbehind, `/(?<!-)-+$/`. It leaves out the Markdown projection, because `remark` itself is that slow: 12 KB of `- ` takes it several seconds.

`database-calls.test.ts` holds the number of database calls of the main actions, and `served-reads.test.ts` holds every GET route and read-only tool to the session and one batch. When a change needs one more, raise the number there, or name the route, and give the reason in the pull request.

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

Then compare the old and the new code: `pnpm run compare:results <old commit> [test files]` runs your tests twice on each, and reports every answer that the tests read, stored row and file that changed. A time, id or token that differs between the two old runs is not compared, so prove the clock with a test of its own. A part whose content differs between the two old runs is listed and not judged. Of a read repeated with no write in between, only the last answer counts. Name the test files of your change: over the whole suite the timing of jobs alone changes about 1 part in 1,000. A difference that stays in a second run is real. For a change to how inputs are grouped, first write a test that saves many random inputs, the empty and the largest included, run it through this command, and leave it out of the commit.

## Lists, search and texts

- A list picks the ids of its page first and reads the card columns only for those. Otherwise a search builds every card of every match.
- The counts beside the filters read `item_tags` without `items` when no filter needs it, and the Highlights page counts only the Items that hold an entry (`item-filters.ts`, `highlights-page.ts`).
- A Topic page finds the Topic, also by the old name of a merged one, and reads its lists in one batch (`topic-page.ts`).
- A Highlights search counts the entries of each Item by the Item, not by the list of matches: the `+` in front of the condition in `entryUnit` (`highlights-page.ts`) keeps SQLite from looking up every match again for every Item. Without it, 3,000 matches took over a second.
- The candidates for Related Items are ranked and read in one statement (`similar-items.ts`), beside the flag for a pending index. Two reads cost one more call and can pair an old rank with a new Digest.
- The filter by web address passes every stored spelling of the address, best first, to the statements of the list (`namedItem`), so an Item deleted after the lookup does not leave the list empty and no call is added.
- Whether an overview covers a Digest is one lookup in a list that is built once (`notBuiltFrom` in `topic-coverage.ts`), not a scan of `built_from` for every Item.
- Whether a Digest covers a thread is decided once for each thread, not for each comment. A search counts Sources, Topics and Tags from one match.
- An article's excerpt parses only the first paragraph, and `coverExcerptOfPair` keeps the newest results.
- Look at a text's length before counting its bytes (`isLongerThan`). Long threads meet several size limits for each comment.
- The words of an article are counted in the page thread with a deadline of their own, or a long page blocks the container. An article whose count fails is still saved.
- The search box waits before it asks, and a term matches at the start of a word only. The Worker finishes a read the browser gave up, and repeated broad matches blocked Node for 12 seconds on 4,000 Items.
- A reload of the library reads every loaded page again. Refreshing only the first page left stale, misordered and missing rows.

## Node database

- Drizzle is patched, see [Drizzle is patched](database-and-search.md#drizzle-is-patched).
- SQLite writes to a write-ahead log (`journal_mode = WAL`), with one sync a commit where the rollback journal needs several, and keeps 64 MiB of pages in memory. `synchronous` stays `FULL`: with `NORMAL` a power cut can lose the last answered writes (`database.ts` of the Node target).
- The connection keeps prepared statements, but none that bound a large value, because SQLite holds on to the last values.
- Only jobs and the minute tick use `jobsDb`, which lets waiting requests run between two calls. Requests stay on `db`: with the pause in requests too, the job loop took a job that a caller had already claimed by hand.

## Jobs and saving links

- `dueIds` reads waiting and expired jobs apart, so the index gives the order. One condition with `or` sorts every due job to take one.
- The batch that closes a job also returns the jobs to start next.
- A batch of links saves new ones in guarded groups, together with the known and repeated ones between them, and answers a run of only known ones from one read (`batch-paste.ts`, `item-queue.ts`). The guard also checks that every known one still exists. After a refusal it saves link by link, so the answers and the point where it stops stay the same. One time counts for a whole group, or a group built across midnight counts for the wrong day.
- A page or a thread that comes with a link is answered from one read of the Item and its open jobs, inside the saving batch for a page (`item-save.ts`).
- An Import holds few links that must be resolved in each batch, because a Worker on Cloudflare's free plan may make 50 outside requests. Its batches go one after the other, because the saved cursor is the last finished batch.

## Export, Restore and Vault

- Export groups Items by the size of their texts. `fitting` stops at the first file that does not fit, because the callers take that many files from the front.
- Export and Restore touch each cell of each row, so the check of a row is one plain loop there and not a Zod schema for each cell (`export-pages.ts`, `export-record-line.ts`, `restore-lines.ts`, `restore-cells.ts`). `crc32` reads eight bytes at a time.
- Restore reads byte ranges of the zip, never the whole file for one step. One job does many steps, but a retry does one, so a step that always fails is still reported.
- A search step of a Restore checks its Items in small groups, each with its own guard, because D1 allows 100 bound parameters a statement.
- A Vault sweep writes the files and the note of an Item together, files first. Ending the sweep after the files sent out one Item a minute. Images read ahead count towards the bytes of the sweep.

## Web app

- The code that draws an Item's text loads together with the Reader (`lazy-pages.tsx`), not after the Item arrives. Once loaded it is used at once (`post-text-module.tsx`) and not through `lazy` or `use`: these suspend even for loaded code, and React then holds the text back until 300 ms after the placeholder.
- A browser that entered a library before asks for the list, the shelf and the look while the session check still runs, not after it (`opening-reads.ts`). The answers are kept under that library and dropped when the session names another one, so the page never draws a list before the session answer. A write in the same tab, a refusal and 20 seconds drop them too (`early-reads.ts`). A write in another tab during the session check does not, so the list can miss it until its next reload. The list request is built by the same functions as the one the page makes later: if the two addresses differ, the page asks twice and gains nothing.

## Waits that keep their order

- `readJob` opens a Source only after it knows that there is no captured page, because opening an X post can already hand it to the bot.
- An Item's old content is read after its images are stored, or the reading is seconds old when the new text replaces it.
- A cold start applies migrations before it looks at old secrets.
