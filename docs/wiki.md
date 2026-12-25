# The library wiki

The agent keeps the wiki from Digests: the Topic pages, the Related Items, the Index and the Log. A weekly check suggests Proposals, and an accepted one becomes a Pin.

## Topic pages and Related Items

- A Digest id is never given out again. So an overview, a Related Items pick and the Pin of a disagreement name the Digest they read, and stop holding when another replaces it.
- A Related Item shows only on the Item it was picked for. A Digest that changes a title, Topic or Summary removes the links that relied on the old one.
- The Items that lose a link get no new pick, or one changed Digest could bill a call for each of them.
- A `related_pick` job with `jobs.single_call` set was queued by an earlier release and makes at most one paid model call.

## Proposals

- A merge runs in units (`merge_runs`) and cannot go back once its Pin commits. A unit that keeps failing holds the answer at `merge-busy` until it succeeds. No action undoes a merge. An Export holds no `merge_runs`, so a Restore starts the run again for an accepted merge whose Pin is in force, and hands one without a Pin back as open.
- The weekly merge checks give the model the ids and names of the Tags or Topics that Items use, and nothing else, so that no rule in code decides which names are worth comparing.
- A check asks only when a name is new since the last finished one. When the names do not fit one request, about 450, new names take up to half of it, oldest first, and the most used names the rest. New names that do not fit stay new, so a big import is worked off week by week. Two little used names that are never in one request are never compared.
- A rejected Proposal stays stored, and it is what keeps its pair from being offered again. One exception: when X withdraws a post, its disagreement Proposals go even when rejected, because their reasons quote it.
