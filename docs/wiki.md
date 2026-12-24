# The library wiki

The agent keeps the wiki from Digests: the Topic pages, the Related Items, the Index and the Log. A weekly check suggests Proposals, and an accepted one becomes a Pin.

## Topic pages and Related Items

- A Digest id is never given out again. So an overview, a Related Items pick and the Pin of a disagreement name the Digest they read, and stop holding when another replaces it.
- A Related Item shows only on the Item it was picked for. A Digest that changes a title, Topic or Summary removes the links that relied on the old one.
- The Items that lose a link get no new pick, or one changed Digest could bill a call for each of them.
- A `related_pick` job with `jobs.single_call` set was queued by an earlier release and makes at most one paid model call.

## Proposals

- A merge runs in units (`merge_runs`) and cannot go back once its Pin commits. A unit that keeps failing holds the answer at `merge-busy` until it succeeds. No action undoes a merge.
- The weekly merge checks propose only pairs found by a loose key or an initialism, so the model judges a short list and never reads all names. A pair it does not return is stored as a Declined pair.
