# Rules of the modules that share a batch

On Cloudflare a write of several modules is one batch, because [a second database call](speed.md) costs a job about 150 ms and would not be all or nothing. So these modules give statements and conditions to their callers. The types do not show the rules below. Keep them when you rewrite the inside of a module, and when you call one.

## All of them

- A condition is one of two kinds. Some are a whole question, such as `sessionIsLive` or `holdsNoRestore`, and work in any statement and in a guard. Others name the columns of a table, such as `digestStillOwed` and `hasDigestSource`, which read `items`, and work only in a statement that reads or writes that table.
- A write that finds its row in another state changes nothing and gives no error. The caller sees it in the rows that the write returns, or puts the condition in the guard of the batch.
- "Before" and "after" mean the place in one batch. A Change puts what must read the old rows in `before` ([how](database-and-search.md#guarded-batches)).

## library-hold

- `heldBatch` and `commit` put the Restore check first. They answer null when the condition of the caller fails, and throw when a Restore holds the Library. `whileOpen` turns that error into an answer, so a route calls them inside it.
- Check the Library that a tab shows (`showsLibrary`) in the batch of the write. A read before the write can be out of date.

## waiting-links

- A try first writes a new `claim` into the row (`tryBegun`, `dueTries`). Every later write of that try carries `tryStands` in its guard. It holds while the row still has the claim and the Library is the same, so a late answer changes nothing after a newer try, a removal or a Restore.
- The list pages by `rowid`, not by a time or the claim. A new try changes those and keeps the `rowid`, so a link keeps its place between two page reads.
- `waitingLinksSaved` goes into the batch that adds an Item. It removes the rows of the sent address, and each row whose own address or `leads_to` is a spelling of the key. `leads_to` is the last known address behind a short link, so a later try that gets no answer keeps it. It is null when nobody saw the short link lead anywhere.
- `waitingLinksRemoved` removes the rows of the given addresses only. `save-link.ts` calls it for the pasted link and the address that Fix address replaces, and `knownItems` and `heldItem` for a held Item that stays as it is.
- A row can stand under an older key of its address. The functions that begin a try, and that remove, replace or read a row, take the address and find the row themselves, so give them the address and never a key.
- `waitingLinkReplaced` runs after the write of the new address in the same batch, and removes the old row only while the new address has one.
- `storedUnopened` writes a row only while no Item holds the address or another spelling of it and no alias holds the address, and checks that inside the statement.

## stored-files

- `restoredFiles` reserves, lets the caller write the bytes, and then gives `holds` and `writes`. Both go into the batch that moves the cursor. The job hands over `written`, so that an attempt that lost its claim deletes its files.
- Read `copiesOf` before the write that removes the names of the files. After the commit, delete the keys that `capturedFiles` gives. They include the copies that a Restore made.

## jobs

- An `opening…Job` only inserts the row. After the commit, give the returned rows to `enqueueRows`. If that fails, the sweep sends the job, up to a minute later.
- Work of an attempt outside its outcome carries `holding(job)`, or a second runner of the same job writes too.
- `closeMatchingJobs` ends the AI tasks first, because it finds them through the open jobs. It runs before the rows that its `when` reads are changed or removed.
- `wokenProviderRetries` and `wokenTaskJobs` make waiting jobs due in the batch of the write that ends their wait. They start with `jobs.wake()` on Node, and on Cloudflare with the next sweep, up to a minute later.
- `writeWakingFetches` writes and wakes the waiting fetches in one batch. Its `when` runs right after the last of `writes`, so it can ask `changes()`.

## ai-tasks

- The table `MOVES` in `ai-task-lifecycle.ts` holds every change of state. An answer or a failure that comes too late changes nothing.
- Each end of a task clears the text that was sent. The text is saved content.
- `wokenBotReaders` finds the jobs through their open tasks, so it runs before `supersededTasks` ends these.

## digest-state

- Compare Related Items and place the Digest first. Clear the left-out X ids just before `digestReplaced` deletes the old Digest and inserts the new one. After anchoring, carry the guarded list forward only for Highlights on the post text.
- Clear the left-out X ids under `hasAheadDigest` before `aheadDigestDeletes` removes Tags and the Digest, all before changing the generation. A withdrawal of a reply alone keeps the ids.
- `digestAfterFetch` runs after the content, the number of the content (`generation`) and the caller's Digest are written.
- Drop a caller's Digest (`suppliedDropped`) in the same batch as the Digest that used it, or it stays and a later Digest job uses it again.
- A failed read keeps a caller's Digest: it waits until text arrives, or `sentDigestDue` uses it at once when the Item has text. It goes without being used only when X says that the post is gone or changed, when the Grok Bot calls a post without stored text unavailable, when the page from the browser that it came with had no usable text for an Item with text, and when a new page or the owner's text replaces what it described.
- An Item that holds text gets no `reason` when its read is given up. `fetch_result` then says `gave-up` or `rate-limited`. Only an unread page from the browser still sets `reason`, because that page waits for Try again.

## export-runs

- A run goes from `running` to `ready` or `failed`. A `ready` one becomes `failed` when a new Export replaces it or an X post is removed. The last states are `removing` and `expired`. `removeExport` saves `removing` before it deletes the files, so nobody downloads an Export that is going.
- `openedExport` and the job of the run go into one batch. A unique index refuses a second live run of the same kind: one Export of the owner and one Daily copy can run together.
- A Daily copy in `ready` still has its upload ahead, so `endedExport` ends it too, and leaves alone a `ready` Export that the owner started.
- `copyStored` goes into one batch with its guard: the run is `ready`, its copy `open`, and the newest migration is that of the build.
- `copiesReplaced` only marks. Pass it `isReplaced` of the bucket, because a marked copy goes at a later hourly round and never becomes good again.
- `retiredExports` runs in the batch that removes the content of X, so no Export the owner started and that holds it stays downloadable. The good copies in the bucket keep the content until newer ones replace them.

## access

- `sessionIsLive` goes into the guard of the write. A session that ended after the last read then changes nothing.
- `confirmOwner` checks the owner key once and gives `still`, the same question for the guard of the write: this owner key, this session.
- A write that replaces the owner key carries `removeAllPasskeys`.
- `addedWithinBudget` and `groupWithinBudget` refuse the batch when the Daily budget is spent. Call them inside `withinBudget` or `budgetAnswered`, which turn that error into an answer. They also raise `added_count`, in a write before the insert that counts only the keys that no Item holds. A delete lowers nothing. `addedToday` is the one reader: it takes the count when `added_day` is today, and otherwise counts the Items of today, which is right until the first save of the day. `added_day` never moves back, so a save that began before midnight cannot wipe the count of the new day.

## catalog and related

- `filed` is the one writer that moves many Items to other Topics and Tags. A Tidying, a Correction and their Undo all use it, always under its `holds`, which names the revision of each Item.
- Only a Correction changes the spelling of a stored name (`respellingWrites`), and only its capitals, for a name that the Item in the call already has. So a Digest, a Tidying or an agent that adds a known name cannot rename it by accident. A call with two capitalizations of one name is refused, because a winner picked from the stored name would flip it back when the call is repeated.
- A new spelling also rewrites the topic and tags search parts of every Item that has the name, and touches these Items (`itemsTouched`): a write of the same Topic raises their revision, which stops a search rebuild that read the old name, and logs them for a running Export, whose Markdown files hold the names.
- `catalogVersion` is computed from the ids of the names that a Digest is told, so no writer has to raise it. It does not see names that only swap places by use, because nearly every new Item would then cost a second AI call.
- `relatedAfterDigest` and `relatedWithdrawn` put their statements in `before` themselves.
