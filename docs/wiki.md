# The library wiki

The agent keeps the wiki from Digests: the Topic pages, the Related Items, the Index and the Log. A weekly check suggests Proposals, and an accepted one becomes a Pin.

## Topic pages and Related Items

- A Digest id is never given out again. So an overview, a Related Items pick and the Pin of a disagreement name the Digest they read, and stop holding when another replaces it.
- A Related Item shows only on the Item it was picked for. A Digest that changes a title, Topic or Summary removes the links that relied on the old one.
- A pick made because a link was lost sends at most one request, retries included, so a pick that keeps failing cannot bill again and again.

## Proposals

- A merge runs in units (`merge_runs`) and cannot go back once its Pin commits. A unit that keeps failing holds the answer at `merge-busy` until it succeeds. No action undoes a merge.
- The weekly merge checks give the model the ids and names of the Tags or Topics that Items use, and nothing else, so that no rule in code decides which names are worth comparing.
- A check asks only when a name is new since the last finished one. When the names do not fit one request, about 450, the new ones go first, oldest first, and the most used fill what is left. New names that do not fit stay new, so a big import is worked off week by week.
- A week whose new names fill the request compares them only with each other, so a pair split between two such weeks is never compared.
- A rejected Proposal stays stored, and it is what keeps its pair from being offered again.
