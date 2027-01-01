# AI tasks and Providers

## Providers and executors

- A failure never falls back to another Provider, because the owner chose where the text goes.
- An executor returns a category and a status, never the output of a failed program, which can hold credentials.
- A Digest that finds Claude Code or Codex signed out fails with the cause `key-refused`, not with one of its own. The database checks the list of causes, so a new one needs a migration, and a Restore refuses every Export from before it. `provider-unset` shows no service notice.
- A Provider save opens a Digest job at once for every Item that has no Digest because no Provider was set, so it can use up a plan's limit. Related Items get no backfill, because that spend needs the owner's approval.

## The task row

- No prompt is kept (owner's decision): `ai_tasks.inputs` is emptied when the wait ends.
- A task keeps neither its answer nor its `context` once it ends, because a withdrawal of one Item could not find its words there.
- A task that sends an Item's Digest lists that Item in `context` with its `id` and `digest`. `readsItem` finds the open tasks by that, and a withdrawal ends them, so a late answer of the Grok Bot is refused.
- A Digest names the reading language in its `context`, and `holds` compares it. So after a change of the language an answer under way is asked for again, and a stored Digest stays as it is.
- The insert of a task repeats the publish condition (`holds`, `promptCurrent`), so text that the Daily check removed is never sent afterwards.
- `ai-task-lifecycle.ts` holds every change of a task's `state`. Its `MOVES` table names the states that each event may start from, and the write itself checks them, so a late event changes nothing.
- A task row does not prove that a request was sent or billed.

## When a Digest opens

A fetch that finds the same text and thread opens no Digest, or a token with the `add` scope could run the Provider with every Paste of a known link. For the same reason `POST /api/v1/items/{id}/digest` works only while the Item has no good Digest.

## Tidying

A Tidying never renames or deletes a Topic or a Tag. It files Items under other names, and a name without Items is hidden everywhere: in the lists a Digest gets, in `GET /api/v1/topics` and in the counts. So a join, a split, a drop and the Undo are one kind of write (`filed`).

- The limits of an answer stand in `tidied`, not only in the prompt, because the titles in the input are other people's words. What is left is a bad answer inside the limits, and Undo is the safeguard for that.
- When the Tags in use and all Items do not fit in one request, the Tags keep to half of its room (`tagsThatFit`), or to what the Items leave free, because a list of every Tag once left no room for an Item. When they need more, the agent sees the most used ones, which are the likely names to join others with, those of the newest Items, and a stretch of the alphabet, where spellings of one word stand together. The id of the job chooses the stretch: every Tag gets its turn without a stored position, and a retry shows the same Tags unless the library changed. Two single-use Tags that mean the same but are spelled far apart may never stand in one request.
- Tags are dropped one by one, in the order of the answer, and a drop that would leave an Item without a Tag is refused. No other Tag is chosen for it: the one that stays is a Tag the Item already had, unless the same answer renames it. The next Tidying that asks for the drop meets the same refusal, so nothing changes from day to day.
- The answer is judged against the library that the AI saw. An Item that was sent and has another Digest, Topic or Tags since then keeps what it has. On an Item that was not sent, a joined Topic or Tag changes as the Item stands when the answer arrives, and Undo gives it back. When the write itself meets a change, the app reads the library again and applies the same answer, without a second AI call.
- A run asks the AI again only after a failure, 3 times at most. Each call leaves a task row and each failure an attempt, so a run with more rows than attempts holds an answer that went stale, for example under a change of the reading language. That run ends, and the next Tidying uses the new settings.
- The insert of the task also checks (`startsWhile`) that every Digest whose title it sends still exists. The write does not check that, because one changed Item must not cost the rest of the answer.
- `tidied_items` holds only the old Topic and Tags, and the old title where a Correction changed it. Undo knows that an Item changed since by two facts, never by comparing names, because a later writer can choose the same ones: each new Digest has a new id, and each later Tidying leaves a row of its own.
- The Undo ends after 7 days, by the database's clock, because the rows would otherwise grow without end. The steps of the last 3 undone Tidyings stay and go to the AI, so that it does not make them again. A Correction has no steps, and its Undo tells the AI nothing.
- An old name can come back when a Digest picks the same word by itself. The next Tidying joins it again. There is no table of old names, because that would be the removed Pins.
- A Correction is a row of `tidyings` with the name of its agent token in `caller`. It checks the library and the revision of each Item in the write itself, because a Restore can put another Item under the same id and revision.
- The Grok Bot gets a Tidying under the kind `proposals` (`kindForBot`), because its installed skill refuses a kind it does not know.

## CLI executors

Every call reads other people's text, so the model must have no tools. The one exception is the run that makes a picture: it has the picture tool and nothing else, inside a boundary ([Made pictures](security-model.md#made-pictures)).

- Claude Code runs with `--tools ""`. Do not add `--bare`: it ignores the plan login.
- Codex has no such switch, so the executor edits its model catalog and checks the loaded tools before each run. Codex also reads `AGENTS.md`, `AGENTS.override.md` and `skills/` from its home, whatever its ignore flags say, so the app reserves all three names before the first run.
- The Codex Provider is for the owner's own server, one login for each Instance, because OpenAI allows an account login only on trusted private infrastructure.

## Made pictures

- A made picture is no AI task and no job: the container's tick makes one as its last step (`makeOwedPicture`), because nobody waits for it and a failure is no alarm. [Jobs, leases and the schedule](jobs-leases-and-the-schedule.md) says when an Item is tried.
- It is a row of `media` with `MADE_PICTURE` as its address, so Export, Restore, the lists and the removal of an Item know it already. A withdrawal that removes the Digest removes the picture too, and so does the removal of pasted text, because the title came from those words.
- The file is the proof: a picture in the folder of the run counts, however Codex ended. A completed turn without a usable picture, for any reason and also after an error of the picture service, leaves a `failed` row whose `position` counts these answers. After the third the Item is left alone until the next fetch, which removes the row. A run with no picture and no completed turn, for example at the plan's limit, leaves no row.
- The file is stored before a row names it. So the file cleanup keeps the files of made pictures while the pause of the run is younger than an hour (`madeWhilePaused`), and only the run that holds the pause writes the row, within 30 minutes of its start. The name holds the time of the try, so a late deletion of the file of a run that was cut off never meets the file of the next try.
- Codex names its thread at the start of its output and its picture folder after the thread. The app reads and deletes only that folder, because another run of the owner's can draw at the same time.
- Only a ChatGPT login draws (`planLoginOf`): with an API key each picture would be billed.

## Grok Bot

- The webhook body carries no library text, no instruction and no callback address, so a fetched page cannot send the callback credential elsewhere. The bot uses the address it already holds.
- Delivery is at least once, so the first valid answer wins.
- A changed address or key fails every running task, so the old party cannot answer it.
- xAI allows 200 webhook calls an hour for one routine.
