# The library wiki

## Topic pages

### Identity

- `topicPath` writes `.` as `%2E`, because the static fallback serves `index.html` only when the last path segment has no `.`.
- `built_from`, a disagreement Proposal and its Pin, and a Related pick name a Digest by `digests.id`. A new Digest replaces the row of its Item and takes a new id. The id is `AUTOINCREMENT`, so SQLite never gives the id of a deleted row to a later row ([SQLite Autoincrement](https://www.sqlite.org/autoinc.html)), and a stored id matches only the Digest it was read from. A merge that rewrites the Tags or the Topic of a stored Digest keeps its id.
- A Restore writes each Digest with its id and raises the counter to the one the Export held, so `built_from` still compares right after a Restore.
- `digests.task_id` is empty for a Digest a caller sent, because no AI task wrote it.

### The overview run's state

When an overview job gives up and no AI task has its id, the failure marker goes to the Topic the job names. A job can give up at its claim, before any attempt.

A job that gives up writes no marker when the stored page covers the current Digest of every Item in the Topic and names no Item that left it. The Topic can come to match its page while the job retries, as when the Item that the page left out is deleted, and the marker would then report a failure the page does not show.

### Item departure

The Topic page and the Vault mirror must stop carrying lines about an Item that left, whether or not a Provider is saved. The revision in `departingOverview` prevents an answer prepared against the former overview from restoring those lines.

## Related Items

A pick shows only on the Item that made it. Showing it in both directions would need a ranking and a reason policy to keep the cap of 5.

### When it starts

Related Items have no backfill for stored Digests. A backfill costs one Provider request for each stored Digest, and that spend needs the owner's approval.

Publishing a Digest queues a pick. The pick sees only the Items that have a Digest when it reads its candidates. In a library seeded in one burst, the first Items to publish see fewer candidates, and an Item's set is not complete until its own next pick.

A reason is written from the title, Topic and Summary of both Items, and from the Tags of the source. A Digest that publishes is compared with the stored Digest in the same write, and the write removes links in two directions:

- **Links that other Items hold to this Item** go when there is no stored Digest to compare with, when its text is newer than the stored Digest covers, or when its title, Topic or Summary differs. Its Tags do not count here, because a pick never sends a linked Item's Tags. When a Provider is saved, the write also queues a new pick for each source that lost a link, and closes an open pick of each such source, a running one included, because that pick read candidates before the new Digest. Its answer can no longer finish, and the new pick starts from the new Digest. A queued ordinary pick with no wait reason stays open, because it has no request outstanding: it reads the new Digest when it runs and keeps the retry policy of every other pick. A pick that waits, such as one that delivered its task to the Grok Bot, already started and is closed like a running one.
- **Links that this Item holds to others** go when there is no stored Digest to compare with, or when its title, Topic, Summary or set of Tags differs. Neither the order of the Tags nor a repeated Tag counts, and two spellings with the same catalog key, such as `AI` and `ai`, are one Tag, so a Digest made again with the same Tags in another order, or with a repeated Tag dropped, keeps the links. The pick sends each Tag of the source once, in the spelling that comes first. The Item's own new pick writes the reasons again.

Until that Digest publishes, the old link shows beside the old title. A Digest that changes none of those fields removes nothing, unless the Item had no stored Digest.

An Item has no links until it has a Digest, so a link beside a missing Digest means the reason cannot be verified. A Restore can bring that state, because an Export reads the tables one after another while the library changes, and can read `digests` before an Item's first Digest and `related_items` after a pick linked it. The first Digest then removes the links in both directions and queues the same picks as any other removal. The Tags are compared as a sorted list of the distinct Tags, or by catalog key when the stored Digest's Tags and the published ones have the same keys, and a stored Digest whose `tags` is not a list, or that holds its `tags` member twice, counts as a different set, because a JSON reader may take either member. The search for candidates reads the Tags as stored, so this change does not alter which Items a pick sees.

Every Digest that publishes for an Item closes the open pick of that Item that a lost link created, whether its request has started or not, so that the new Digest gets a pick of its own with the retry policy of every other pick; the one-request cap belongs to the old Digest's pick. Any other open pick of the Item stays open, and its answer is refused while it was prepared against the old Digest, because a Digest has a new AI task id each time it publishes.

The test is the generation of the stored Digest and those fields. A re-Paste of the same text, or a refresh by fetch that finds the same text, carries the stored Digest forward to the new generation when that Digest covered the generation the text was compared at, so the links stay and the Reader keeps its thread and read marks. A Digest the caller sends with it, and a Digest made again for the same version of the text, such as after a Provider change, keep the links while none of those fields differs. When one does, the links go until the next pick writes a reason from the new Digest, and an empty or refused pick leaves them missing. A re-Paste of replaced text whose Digest has not published yet is not carried: the stored Digest covers an older generation, so its Digest removes the links that other Items hold to it, even when it is byte for byte the stored one.

A pick that a Digest creates for a source that lost a link sends the Provider at most one request, retries included. An empty pick, which finds no candidate, sends none. The cap counts the requests the Instance itself sends to a Provider. The job carries a mark that is set when it opens and spent when the request starts, so a retry, a lease that expires and a stale answer never send a second one. A refusal ends the pick after that one attempt, and a stale answer is not asked again, so the source's next Digest queues the next pick. A refusal that the Provider adapter marks `undispatched` (the wait for a CLI slot was cancelled, or the check of the tools Codex loads failed or was interrupted before the model command started) restores the mark, and the ordinary retry policy then applies. An HTTP error, a timeout of a request and any other refusal count as sent, so the mark stays spent. Picks that other Digests create keep the retry policy of every other pick.

When the Provider is the Grok Bot, the Instance does not send a model request. It delivers the task to the Bot through the separate task path and waits for the answer, so the cap does not apply there, and the cap says nothing about what the Bot does with the task.

### Status and cost

- The Reader shows no status for a pick, only the kept set. "Not run", "failed" and "picked none" therefore look the same, and no Try again exists. A later Digest of the Item runs the pick again.
- An Import of 100 links can add up to 100 Related Items picks plus retries, and the CLI Providers run 2 tasks at a time.

### The candidates

A long title must leave room for the Tags. The search takes up to 12 distinct words, Tags first and then the title, skipping common English function words. A Topic can connect Items that use different words. If the search finds fewer than 20 candidates, the newest saved Items in the same Topic with a Digest fill the remaining places. The source and Items already found are excluded.

- The pick reads the candidate ids and then their Digests, in two reads. An Item that is deleted, or that loses its Digest, between them leaves a candidate with no Digest, and a pick on the shorter list could replace the source's links with a set that no database state gave: an empty list writes an empty set, which removes the link to a candidate that still matches. The read therefore selects the candidates again, up to 3 times, and the job waits 5 seconds without counting an attempt and writes nothing when each of the 3 reads lost a candidate. A candidate whose stored Digest cannot be read is left out, with no new read, because it is not a change.
- The terms are joined with `OR`, because `AND` would match almost nothing. This reason is not verified ([Open items and unverified claims](architecture/open-items-and-unverified-claims.md)).
- `bm25()` works only where the FTS5 table is the row source, so `min(bm25(...))` over a `GROUP BY` fails on both targets. The query scores the rows in a materialized CTE, and the outer query takes the minimum for each Item.

### After a merge

A reason is written from the title, Topic and Summary of both Items and from the Tags of the source. An accepted merge rewrites two of these fields in stored Digests, so each unit of the merge removes the links that the rewrite made out of date, in the same guarded write:

- **A Topic merge** removes the links that a moved Item holds and the links that other Items hold to it, for each Item whose stored Digest names a Topic other than the one it moves to.
- **A Tag merge** removes only the links that a rewritten Item holds. A pick never sends a linked Item's Tags, so the links other Items hold to it stay.

The same write queues the Vault note of each source that lost a link, including the sources outside the merge. The merge opens no pick. It closes each open pick of a source that lost a link, including a running pick. Otherwise a stale answer or an expired claim could trigger another Provider request. A link can return when the source’s next Digest queues another pick. Other open picks keep their usual retry policy. If the merge changed a Topic or Tags that a pick read, the write refuses its stale answer.

## The Log

### Recording

A Log write binds a list as one JSON value, because D1 allows at most 100 bound parameters in one statement ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)).

### The read and the page

A Log row has no `title` attribute, because a tooltip cannot be opened by keyboard or touch.

### Identity

`log_entries.item_id` cascades on delete, because an entry holds the Item's title and Tags.

## Proposals

### The lifecycle

A merge Accept that claimed its row and then finds the row gone answers `done` only when the Pin of that merge exists. The first unit commits the Pin, and the row cannot go back to `open` after that. A row that is gone without its Pin answers 404.

### The read

`GET /api/proposals` reads the eligibility, the quote, the Item and the title of a page in one batch. A later read could pair a row with a subject that the row was not chosen for.

### Accept

#### Lost Highlight

Accept leaves no Pin, because a Pin keeps a regeneration from undoing a correction, and nothing regenerates a Highlight.

#### Overview update

A Topic whose uncovered Items have only unparsable Digests is never covered. Its row comes back in a later weekly check after each Accept, until the owner rejects it. The design accepts that repeat.

#### Merge

- The Tag rewrite writes `$.tags` alone, so it does not undo a concurrent Topic rewrite of the same Digest.
- A stored Digest whose text holds a second `tags` key keeps its text, because SQLite and `JSON.parse` read that key differently. Its link still moves.
- An unparsable Digest never stops a merge, because one running merge blocks every other merge Accept.
- A Topic unit also sets the `topic` of each moved Item's stored Digest to the survivor's name. A stored Digest must not name a Topic that no longer exists, because the Export and the Vault mirror carry it. The Reader shows the linked Topic's name either way.
- A Topic unit closes only when no Item and no Log entry names the losing Topic. Digest publication keeps adding Log entries for a Topic, so a Topic with few Items can need more than one unit for its Log entries.
- One overview run covers at most 40 Items (`ADDED_READ_LIMIT`), so the overview chain after a big merge is long. On 2026-11-12 a merge that moved 600 Items needed 16 jobs and 16 Provider requests on Claude Code.

**Who runs the units.** The Accept route and the `merges` sweep stage call one function, because a Topic unit that opens an overview job must wake the runner.

**A unit that keeps failing.** No `failed` state exists, because a merge cannot go back to `open` once its Pin committed. A unit that keeps failing therefore holds the merge lock, and `merge-busy` refuses every other merge Accept until a later run commits the unit. A failure of the first unit hands the row back to `open`, so the owner can press Accept again. A request that ends after the claim and before the first unit commits leaves the row `accepting` at revision 0, and the `merges` stage runs the first unit on the next tick. The page points the owner to the `merge-unit-failed` log line.

**Query budget.** These numbers are why a Tag unit moves up to 100 Items, a Topic unit up to 500 Items and 500 Log entries, and one request runs up to 50 units.

- A unit costs 4 D1 queries: 3 reads and 1 batch, which counts as one query ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). 50 units cost about 200, under the 1,000 queries that one Workers Paid invocation may make.
- The largest bound string is the JSON of a Tag unit's read state. Its largest observed size was 509,401 bytes on 2026-11-15. The same page allows 2,000,000 bytes.
- On 2026-11-12, local D1 ran a Topic of 25,101 Items as 50 units in the request and the last 101 Items in one scheduled event.
- The CPU time of a unit on a deployed D1 is not measured ([Open items and unverified claims](architecture/open-items-and-unverified-claims.md#proposals)).

### Pins

Publication guards the Pin resolution it used with a guard of its own, apart from the catalog guard. The model path drops its catalog guard after `MAX_STALE_REQUEUES`, and the caller path has none.

#### The address of a merged-away Topic

The `topic=` filter of `GET /api/items` and the Index do not follow a Pin. A filter is built from live lists, and an address is stored by the owner.

#### The Pin of a disagreement

An `items-disagree` Pin stores the pair key in `from_key` and the reason in `from_name`. The table cannot make those columns nullable without a second rebuild of `pins`.

The reason is the agent's own sentence and cites no Item text beyond what the agent wrote. This claim is not verified ([Open items and unverified claims](architecture/open-items-and-unverified-claims.md)).

### The weekly Tag and Topic checks

- **Candidate pairs.** The two pairing rules of `candidatePairs`, a loose key (letters and numbers only, one final `s` dropped, English only) and an initialism, are a design choice. Accents stay in the loose key, because `catalogKey` keeps `café` and `cafe` apart on purpose. Both rules only produce pairs for the model to judge: `c`, `c++` and `c#` meet under the loose key and are different things. No embeddings exist, so a semantic duplicate that neither rule pairs is never proposed. A group of Tags, or of Topics, that share one loose key keeps only its `TAGS_PER_LOOSE_KEY` entries with the most Items before pairing, because the pairs of a group grow with the square of its size and the names come from saved content. An entry below the cut meets no pair with its own group until the entries above it merge or lose their Items. It can still be the long form of an initialism pair, because the initialism rule reads every entry and pairs it with the capped group of its initials.
- **Paged reads.** The run reads the Tags or Topics that have an Item in pages of 1,000 by id, because D1 caps one result at 50 MB. It reads the rows of its kind from the subject table in one query, because a row is under 100 bytes and at most 20 rows are added a week, so they need about 480 years to reach 50 MB (guess).
- **Disjoint pairs.** `disjointPairs` takes a pair only when neither Tag is in a pair already taken. The model can then return every pair it judges a match, so a sent pair it does not return is a real no and is stored as `declined`.

### The weekly Highlight check

- The check calls no model, but its claim still needs a saved Provider, like the model checks. The page's empty state says that the weekly check needs a Provider, and the shared condition keeps that true.
- The check is one batch, and the order of its statements carries the logic. The overview check uses the same batch. The claim comes right before the insert, because the insert reads `changes()` to learn that the claim won. The delete of `open` rows comes after the insert and runs only when `scheduled_runs` holds this tick's time, because a tick that lost the claim must delete nothing.

### The weekly overview check

The check finds Topics with `overviewGap` and not with `coverageGaps`, because `coverageGaps` also counts removed Items.

### The weekly disagreement check

#### Which Topics are read

The membership text is built with `group_concat(... ORDER BY ...)`, which needs SQLite 3.44 or later.

#### The run

The store batch deletes the stale and the pinned `open` rows before it inserts. Otherwise a hidden row of a pair that the run judged again could keep the pair's slot in `items_disagree_proposals_pair`.

#### What hides and deletes a row

Nothing deletes an `open` row whose two Items sit in two Topics. A Topic merge of more than 500 Items commits in units, so a pair can sit in two Topics between two units. The row lists again when the merge ends.

### The page

- The accessible names of a disagreement row carry the first 40 characters of each Summary, because Items often share a title, and two rows would otherwise read the same.
- The failed-merge note has no live role. Its count rises about once a minute, and each rise would be announced again.
- The empty state shows the last claim date and says no more, because a claim time does not prove that a check finished.

### Identity

- Deleting an Item deletes the `highlight-lost` rows of its Highlights in any state, because the quote a row showed is the owner's own text, kept nowhere else.
