# Jobs, leases and the schedule

## Jobs

The `jobs` row, not the queue message, is the source of truth for a job. A lost message, a discarded retry or a restart therefore loses no work. The Vault writer is not a job, because it is Instance-wide work and no Item owns it.

## One run per job

An attempt whose runner died counts when the next runner takes over its expired claim. A job that always kills its runner therefore still reaches `gave-up`.

The result, the Item's status and the job's `done` state commit in one guarded batch. A crash therefore never leaves a `done` job with a `processing` Item.

## Deadlines, attempts and retries

Every job deadline, with its claim margin, stays below the 15 minutes of wall time a Queues consumer gets ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). A Digest run makes one model call, which keeps the 12-minute Digest job under that limit.

The Worker sets `limits.cpu_ms` to 300,000, the Workers Paid maximum, because a Queues consumer gets 30 seconds of CPU by default ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).

The deadline sets only the length of the claim, and the engine aborts nothing. An Export slice, a Restore unit and a Digest attempt on the caller path take no signal. When the claim of such an attempt expires, a second runner can take over the job while the first still runs, and the first keeps its container loop slot until it ends.

A wait that an HTTP Provider's `Retry-After` sets spends no attempt, so the attempt count does not end a job whose Provider keeps asking for a wait longer than the normal delay ([Refusal mapping](ai-tasks-and-providers.md#refusal-mapping)).

## Waiting for a vendor

The Worker clamps a queue message delay to 86,400 seconds, the Queues maximum ([JavaScript APIs](https://developers.cloudflare.com/queues/configuration/javascript-apis/): "Must be an integer between 0 and 86400"). The sweep delivers a row that is due later than that.

A Tag or Topic merge wakes the jobs that wait on the Grok Bot only in the unit that retires the merged-away Tag or Topic. A job woken by an earlier unit would send its task again on a half-merged library.

The deferral that sends a job to its task's deadline is due at once when the kind's `current` no longer holds or reads NULL. A wake cannot reach a job that still holds its claim, so this covers an input that moved while the job sent its task.

A wake by a write that moved nothing the job reads costs one claim of each waiting job. At most 10 jobs wait (`GROK_BOT_IN_FLIGHT`).

## The export and restore jobs

The sweep deletes every object of an `expired` Export, because a run that a pause held past its claim can write objects after the removal.

## Fetched Items and Digests

A successful fetch that stores other content than the Item holds moves the content generation, even when the new text is empty, such as a repository without a README or a Link-only result. A Digest that started on the old text then fails its generation check and does not publish over cleared text. A fetch that finds the same text, thread and repository description leaves the generation as it is ([Reading progress](decisions-and-evidence.md#reading-progress)).

## Digest failures and retries

### Stale input

An attempt stores no failure marker when the Item's content or caller-sent Digest changed while it ran. The marker would describe input the attempt never read, so the job requeues and the next attempt reads the new input.

### Attempts belong to a generation

A Digest job's attempt count starts again at 0 when the Item's content generation moved since the last claim, so new content gets its own 3 attempts. The count also starts again when the Item holds another caller-sent Digest than at the last claim, because a Paste that sends a Digest with unchanged content leaves the generation as it was. Without that rule, a claim that expires on its third try would close the job on a Digest that no attempt read. The job row names the caller-sent Digest of its claim, and a write is the holder's only while the row still names it (`holding`), so a runner of an earlier claim cannot write under the claim that started the count again. The failure marker is never written for content or for a caller-sent Digest that had no attempt. The count of an `x_verify` job never goes back, because a newer X answer closes the open `x_verify` job and opens another. Its file keys therefore never repeat ([Files](database-and-search.md#files)).

### A caller-sent Digest that arrives mid-attempt

A job that runs out of attempts while the Item still holds the caller-sent Digest the job claimed opens no new Digest job and stores the marker. The job failed 3 times on that Digest, so a repeat would fail the same way. On 2026-12-19 a `supplied_digests` row whose `tags` held a number, written by SQL because no Paste and no Restore stores one, made `attemptCaller` throw on each of the 3 attempts. The job closed, and 5 runs of `sweepDigests` and one of `requeuedDigests` opened no other Digest job for the Item.

### The reason of a failed Digest

A Grok Bot error report (`bot-error`) names no cause, because the Instance keeps none of the bot's error text. A Digest that ends on it is stored as `provider-down`: the bot took the task and returned no Digest, and `gave-up` would say only that the tries ran out.

A Digest job can run out of tries outside an attempt, when the claim of its last try expires. No attempt is there to name the cause, so the marker takes the refusal of the last AI task the job finished (`markAttemptsSpent`), whatever the Provider, and `gave-up` only when the job finished no task. Every AI task of a job records the job's id for this.

### Digest state and retry

A Provider save, and an active OpenRouter Connect, open Digest jobs for every eligible older Item (`saveWithDigests`). Saving a Provider can therefore start model calls at once.

## Owed Digests

While Grok Bot is the Provider, the sweep opens Digest jobs for Items that have a Digest source and neither a Digest nor the failure marker. Every Item ends in one of the two, so the rule needs no memory and repairs Items that an older release left without a job. A model Provider is left out, because its Save opens the jobs, and an OpenRouter Connect whose key is not active yet must open none.

## New Topics and Tags

After 3 stale requeues, a model result skips the catalog-version guard and publishes by key. It may add near-duplicate names, which avoids starvation while other jobs keep changing the catalog. The weekly Tag-merge and Topic-merge Proposals can suggest merging such a name ([Proposals](../wiki.md#proposals)).

A Grok Bot Digest skips the catalog guard at its first answer, because every requeue sends a new bot task that costs a full bot run. A caller-sent Digest skips it too, because no model can revise it.

## The Reddit turn

The container runs 4 jobs at once, and two fills side by side would double the request rate of the owner's Reddit account. The account step of a Reddit fetch is therefore a queue in the database, and one fill runs at a time, oldest job first. A waiting job checks for its turn about once every 5 minutes and does not poll.

Closing or deleting the job of a fill that is running does not free the turn. The turn stays held until `busy_until` runs out, at most the fill deadline plus the claim margin after the fill took it.

## The weekly claims

The Topic check has a claim row and a batch of its own, apart from the Tag check. The job insert decides with `changes() > 0` right after its own claim, and a second insert after the Tag claim would read the first insert's count.

The Proposals page's "last check" is the latest weekly claim. It does not say that a check finished.

## Schedule

The tick calls no model, because a Cron Trigger under an hourly interval gets 30 seconds of CPU ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).

A stored sweep time more than one spacing ahead of the clock counts as old. A step back of the container host's clock therefore does not stop the sweeps.

The sweep re-queues due jobs before its other stages, so a later stage can fail without costing a lost queue message or an expired claim its recovery.

## Container restart

`STOP_WAIT_MS` is `HOP_DEADLINE_MS` plus `STOP_MARGIN_MS` (1 s), so 9 s, and at most `STOP_BUDGET_MS`, the 10 s default of `podman stop` (`CONTAINER_STOP_GRACE_MS`) minus the margin. A fetch that was mid-hop when a graceful stop began ends on its own 8 s deadline inside the wait. Such a job writes its result in the stopping process, so the next start counts no attempt. A crash, or a job still running when the wait ends, leaves its claim for the next start, which counts the lost attempt. If `HOP_DEADLINE_MS` rose above 9 s, the cap would cut the wait before a fresh hop reached its deadline, and that job would take the lost-attempt path; a hop that finished before the cut would still write its result. Without the cap the wait could pass the 10 s grace and `podman stop` would kill the process.

Against a stalled fetch (2026-11-07), `podman restart` returned after 8.7 to 9.3 s (3 runs) with `attempts: 0`, and `podman kill --signal KILL` followed by `podman start` gave `attempts: 1` and `state: done`.

One container runs on a volume. A second container started on the same volume expires the claims of the first one's running jobs and takes them, so the job runs in both and each attempt counts. A run on one database file (2026-11-10) showed that only the second could write. Nothing stops that start, and one volume is not a supported way to share one library between two containers.
