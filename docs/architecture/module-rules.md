# Rules of the modules that share a batch

On Cloudflare a write of several modules is one batch, because [a second database call](speed.md) costs a job about 150 ms and would not be all or nothing. So these modules give statements and conditions to their callers. The types do not show the rules below. Keep them when you rewrite the inside of a module, and when you call one.

## All of them

- A condition is one of two kinds. Some are a whole question, such as `sessionIsLive` or `holdsNoRestore`, and work in any statement and in a guard. Others name the columns of a table, such as `digestStillOwed`, `hasDigestSource` and `hasDigestContent`, which read `items`, and work only in a statement that reads or writes that table.
- A write that finds its row in another state changes nothing and gives no error. The caller sees it in the rows that the write returns, or puts the condition in the guard of the batch.
- "Before" and "after" mean the place in one batch. A Change puts what must read the old rows in `before` ([how](database-and-search.md#guarded-batches)).

## library-hold

- `heldBatch` and `commit` put the Restore check first. They answer null when the condition of the caller fails, and throw when a Restore holds the Library. `whileOpen` turns that error into an answer, so a route calls them inside it.
- Check the Library that a tab shows (`showsLibrary`) in the batch of the write. A read before the write can be out of date.

## stored-files

- `restoredFiles` reserves, lets the caller write the bytes, and then gives `holds` and `writes`. Both go into the batch that moves the cursor. The job hands over `written`, so that an attempt that lost its claim deletes its files.
- Read `copiesOf` before the write that removes the names of the files. After the commit, delete the keys that `capturedFiles` gives. They include the copies that a Restore made.

## jobs

- An `opening…Job` only inserts the row. After the commit, give the returned rows to `enqueueRows`. If that fails, the sweep sends the job, up to a minute later.
- Work of an attempt outside its outcome carries `holding(job)`, or a second runner of the same job writes too.
- `closeMatchingJobs` ends the AI tasks first, because it finds them through the open jobs. It runs before the rows that its `itemIds` reads are removed.
- `wokenProviderRetries` and `wokenTaskJobs` make waiting jobs due in the batch of the write that ends their wait. They start with `jobs.wake()` on Node, and on Cloudflare with the next sweep, up to a minute later.
- `writeWakingFetches` writes and wakes the waiting fetches in one batch. Its `when` runs right after the last of `writes`, so it can ask `changes()`.

## ai-tasks

- The table `MOVES` in `ai-task-lifecycle.ts` holds every change of state. An answer or a failure that comes too late changes nothing.
- Each end of a task clears the text that was sent. The text is saved content.
- `wokenBotReaders` finds the jobs through their open tasks, so it runs before `supersededTasks` ends these.

## digest-state

- `digestReplaced` deletes the old Digest and inserts the new one. What compares with the old one runs before: the Related Items, the Vault notes, the log entry (`ingest` or `digest`) and the old Topic's overview.
- `aheadDigestDeletes` removes the Tags first, because it finds them through the Digest.
- `digestAfterFetch` runs after the content, the number of the content (`generation`) and the caller's Digest are written.
- Drop a caller's Digest (`suppliedDropped`) in the same batch as the Digest that used it, or it stays and a later Digest job uses it again.

## vault-queue

- `STALE.itemDeleted`, `itemDependents`, `digestLinked`, `topicMoved` and `fetchedTitle` find the notes through the rows of before, so they run before the write. `itemDependents` also reads the Related Items, so it runs before those links go.
- `logAppended` and `disagreementAccepted` ask `changes()` and are built together with the write they count.
- A note gets a new `sequence` each time it is queued. `noteMirrored` removes a note only up to the sequence that was read, so a change during a sweep is written by the next one.

## log

- `loggedDigest` reads the new Topic and Tags and the old Digest, so it runs after the first and before the second.
- `loggedTopic` takes the statement that it counts, `bumpVersion`, which itself counts the insert of the Topic. So these three stay together in that order.
- `LIBRARY_LOG_ENTRY` leaves out the lines about Vault files, which an empty library can hold. The start of a Restore removes them with `vaultFileLogDropped`, because the ids in the zip can be the same.
- `loggedMerge` reads the run of the merge, so it runs before the run is removed.

## export-runs

- A run goes from `running` to `ready` or `failed`. A `ready` one becomes `failed` when a new Export replaces it or an X post is removed. The last states are `removing` and `expired`. `removeExport` saves `removing` before it deletes the files, so nobody downloads an Export that is going.
- `openedExport` and the job of the run go into one batch. A unique index refuses a second live run of the same kind: one Export of the owner and one Daily copy can run together.
- A Daily copy in `ready` still has its upload ahead, so `endedExport` ends it too, and leaves alone a `ready` Export that the owner started.
- `copyStored` goes into one batch with its guard: the run is `ready`, its copy `open`, and the newest migration is that of the build.
- `retiredExports` runs in the batch that removes the content of X, so no Export the owner started and that holds it stays downloadable. The good copies in the bucket keep the content until newer ones replace them.

## access

- `sessionIsLive` goes into the guard of the write. A session that ended after the last read then changes nothing.
- `addedWithinBudget` and `groupWithinBudget` refuse the batch when the Daily budget is spent. Call them inside `withinBudget` or `budgetAnswered`, which turn that error into an answer.

## wiki and related

- The writes of `placedDigest` run before the new Digest is stored. After the commit, `enqueueOverviewsOf` sends the overview jobs that they opened.
- `relatedAfterDigest`, `relatedOfItemsDropped` and `relatedAroundItemsDropped` put their statements in `before` themselves. `relatedWithdrawn` does not, because the Vault notes of the linking Items are found through the same rows.
