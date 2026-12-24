# Jobs, leases and the schedule

- The `jobs` row is the truth, not the queue message. The result, the Item's state and `done` commit in one batch.
- The deadline of every job plus the margin of its claim stays under the 15 minutes a Queues consumer gets, so a Digest run makes one model call. The deadline only sets the claim and aborts nothing, so a second runner can overlap the first.
- The cron tick calls no model, because it has 30 seconds of CPU.
- Queues delays a message 24 hours at most. The sweep delivers a row that is due later.
- Attempts start again when the content or a caller-sent Digest changes, but never for `x_verify`, because its file keys name the attempt and must not repeat.
- After `MAX_STALE_REQUEUES` a Digest publishes even when the lists of Topics and Tags changed meanwhile. That can add a near-duplicate name, and without it a busy library could hold a Digest back forever.
- Fills through the Reddit account run one at a time, so two jobs never double the request rate that Reddit sees for the owner.
- A container stop waits for one fetch hop and a second more, inside the 10 seconds Podman gives.
- Two containers on one volume are unsupported, and nothing prevents them.
