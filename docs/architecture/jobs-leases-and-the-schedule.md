# Jobs, leases and the schedule

- The `jobs` row is the truth, not the queue message. The result, the Item's state and `done` commit in one batch.
- The deadline of every job plus the margin of its claim stays under the 15 minutes a Queues consumer gets, so a Digest run makes one model call. The deadline only sets the claim and aborts nothing, so a second runner can overlap the first.
- The cron tick calls no model, because it has 30 seconds of CPU.
- Queues delays a message 24 hours at most. The sweep delivers a row that is due later.
- Attempts start again when the content or a caller-sent Digest changes, but never for `x_verify`, because its file keys name the attempt and must not repeat.
- After `MAX_STALE_REQUEUES` a Digest publishes even when the lists of Topics and Tags changed meanwhile. That can add a near-duplicate name, and without it a busy library could hold a Digest back forever.
- A Waiting link has no job. The sweep tries it 5 minutes, 30 minutes and 2, 6, 12 and 24 hours after the first try, and then leaves it to the owner. A link that a call had no time to open is due at once, and its day starts with the first try. A try that dies is due again after 10 minutes.
- An Item whose read or Digest failed because its service failed is owed. Once a day the sweep opens one such Item for each service, chosen at random (`sweepOwedReads`). Only after a post was read or a Digest was made since then does it open the rest, once, so a broken service costs one try a day. Any post or Digest counts, also one from a new Paste; an answer that a post is gone does not, and neither does a failure of another kind. Each service has two rows in `scheduled_runs`: the daily try and the release of the rest. A change of the reader of X links, or a save of the Provider, ends the row of the daily try, so the next sweep tries one Item. A save of the Provider opens at once only the Digests that had no Provider. An X Item with a recorded charge and no post is never opened by itself.
- A Tidying opens in the sweep after 5 new Digests, a day after the last one at the earliest, once no Digest came for 10 minutes and the library holds 10, and while no pick of Related Items is open. Its run counts when it opens, so one that fails for good waits for 5 more Digests: each try is an AI call. Its job is about the newest Item with a Digest, because a job of its kind needs an Item.
- A container stop waits for one fetch hop and a second more, inside the 10 seconds Podman gives.
- Two containers on one volume are unsupported, and nothing prevents them.
