# The library wiki

The agent keeps the wiki from Digests: the Topic pages, the Related Items, the Index and the Log. A weekly check suggests Proposals, and an accepted one becomes a Pin.

## Topic pages and Related Items

- A Digest id is never given out again. So an overview, a Related Items pick and the Pin of a disagreement name the Digest they read, and stop holding when another replaces it.
- A Related Item shows only on the Item it was picked for. A Digest that changes a title, Topic or Summary removes the links that relied on the old one.
- A pick made because a link was lost sends at most one request, retries included, so a pick that keeps failing cannot bill again and again.

## Proposals

- A merge runs in units (`merge_runs`) and cannot go back once its Pin commits. A unit that keeps failing holds the answer at `merge-busy` until it succeeds. No action undoes a merge.
- The weekly merge checks propose only pairs found by a loose key or an initialism, so the model judges a short list and never reads all names. A pair it does not return is stored as a Declined pair.
