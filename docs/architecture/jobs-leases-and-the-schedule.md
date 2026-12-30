# Jobs, leases and the schedule

- The `jobs` row is the truth, not the queue message. The result, the Item's state and `done` commit in one batch.
- The deadline of every job plus the margin of its claim stays under the 15 minutes a Queues consumer gets, so a Digest run makes one model call. The deadline only sets the claim and aborts nothing, so a second runner can overlap the first.
- The cron tick calls no model, because it has 30 seconds of CPU.
- Queues delays a message 24 hours at most. The sweep delivers a row that is due later.
- Attempts start again when the content or a caller-sent Digest changes, but never for `x_verify`, because its file keys name the attempt and must not repeat.
- After `MAX_STALE_REQUEUES` a Digest publishes even when the lists of Topics and Tags changed meanwhile. That can add a near-duplicate name, and without it a busy library could hold a Digest back forever.
- A Waiting link has no job. The sweep tries it 5 minutes, 30 minutes and 2, 6, 12 and 24 hours after the first try, and then leaves it to the owner. A link that a call had no time to open is due at once, and its day starts with the first try. A try that dies is due again after 10 minutes.
- An Item whose read or Digest failed because its service failed is owed. Once a day the sweep opens one such Item for each service as a probe (`sweepOwedReads`). Only when the probe shows that the service works again does it open the rest, so a broken service costs one try a day. A probe that ends as `api-not-repeated` shows no such thing: X may have billed it and still be broken. A change of the reader of X links makes a probe due within a minute. A save of the Provider opens every Digest that waited for it, without a probe. The probe has a row of its own in `scheduled_runs`, which names the Item and goes when its job ends.
- A container stop waits for one fetch hop and a second more, inside the 10 seconds Podman gives.
- Two containers on one volume are unsupported, and nothing prevents them.
