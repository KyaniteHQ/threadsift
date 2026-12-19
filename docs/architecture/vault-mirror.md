# Vault mirror

## Paths

Vault paths use Item and Topic ids, not titles, so a note keeps its path through a refresh, a rename, an Export and a Restore. A title-based name, as the Export uses, would move the note.

## Queue

`STALE` declares which change makes which notes stale. The lint rule that guards it reads only imports. A writer that changes data a note shows and never calls `STALE` is not refused.

`ITEM_NOTE_FORMAT` names the layout of an Item note, and `vault_settings.item_note_format` holds the layout the Vault last queued. The first drain of a build whose constant is higher queues every Item note and stores the constant in the same batch (`requeueItemNotes`). A migration cannot do this, because the previous Worker, which never reads the column, would drain the queue with the old layout between the migration and the new Worker. Raise the constant in the change that alters the note.

The root `Log.md` links only to published month notes, so its links stay valid while a month is parked.

A queue row names its note by `kind` and one number, `subject_key`: an Item or Topic id, a log month as `YYYYMM`, or 0 for the Index and the Log. The number has no foreign key, because a note must outlive its Item or Topic so that the writer can remove its files. The check of each queue table holds the number to its kind, and the code reads a row only as a `VaultSubject`, where the Index and the Log carry no number.

## One writer

Folder mode uses synchronous filesystem calls on purpose, so the queue check and the publication of a file stay in one Node turn.

## Bounds, files and retry

GitHub GraphQL returns rate-limit errors with HTTP 200, so the writer checks for them on every answer ([GraphQL limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)).

## Settings

Verify cannot prove Contents write permission or the right to push to a protected branch. The mirror needs Contents write on its repository, and fine-grained tokens work ([GraphQL authentication](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql#authenticating-with-a-personal-access-token)).

## Wikilinks

- A wikilink uses Obsidian's full vault-relative path, such as `[[Threadsift/topics/topic-12|Build tools]]`, so two notes with the same title stay distinct.
- Obsidian 1.15.1 renders brackets, pipes and ampersands literally in the label. An invisible word joiner separates consecutive brackets and keeps a final closing bracket inside the label. It also follows each `<`, each `!` before `[` and each `%` before `%`, because GitHub renders a title or Topic name in a label as Markdown, where it would add HTML, an image or a comment.
- No path or link depends on an alias or a plugin.
- The Log keeps historical names as plain text, so a Topic merge leaves no dangling link in the history.

Sources: [Obsidian internal links](https://help.obsidian.md/links), [Obsidian aliases](https://help.obsidian.md/aliases), [vault-relative link setting](https://help.obsidian.md/settings#Files+and+links).

## File ordering and byte budget

GitHub's [FileAddition and FileChanges](https://docs.github.com/en/graphql/reference/git#fileaddition) require full base64 contents and unique paths, and a deletion must name an existing path. So the writer adds an Item's assets in earlier commits and writes its note last. When it removes an Item, it deletes the note before the assets.

An Item file above GitHub's 100 MiB limit is left out ([GitHub large files](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)).

Memory is a tighter limit than the GitHub request envelope.

- GitHub answered `The request payload cannot be larger than 45MB` to a 55,925,619-byte mutation of twenty 2 MiB images, and a 97,779-byte mutation of 500 small files reached its expected-head guard (probed on 2026-11-17 with an impossible `expectedHeadOid`, so no commit landed). These are measured responses, not a published numeric schema guarantee.
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/#memory) give 128 MB per isolate, shared by its invocations. For a raw budget B, base64 is at most 4B/3 plus per-file padding. UTF-16 base64 strings, a UTF-16 JSON copy and the UTF-8 network body cost about 20B/3. Reserving another 4B for the raw batch, the current file, hashing and text, and 32 MiB for other work, gives about 117.3 MiB at B = 8 MiB, below 128 MB. This is a conservative allocation model with chosen headroom, not a production memory measurement. `VAULT_FILE_BYTES` is that 8 MiB.
- The resulting base64 body is about 10.7 MiB plus paths and the envelope, below the measured 45 MB refusal. The twenty-image case therefore needs several commits.

[CreateCommitOnBranchInput](https://docs.github.com/en/graphql/reference/commits#createcommitonbranchinput) owns the expected-head contract.

## Folder mode

### Ownership

The writer owns a file through a hard-link receipt under the hidden `.written` folder. A file that another program replaces loses that ownership.

### Directory races

Node has no `openat2` and no directory-relative rename or link. So the `/proc/self/fd` check of a directory and the write into it are two system calls. A process that renames a directory inside that gap sends that one write outside the vault.
