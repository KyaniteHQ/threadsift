# Vault mirror

## Queue

- A writer that changes data a note shows declares the note in `STALE`. No check finds one that does not.
- A change to the layout of a note queues nothing. Each note keeps its layout until its subject changes or the owner saves the vault settings again, which queues every note.
- Paths hold ids and never titles, so a new title moves no file.

## One writer

- Folder mode uses synchronous file calls, so the check of the queue and the write of the file stay in one turn. A network mount that stops answering therefore freezes the whole Instance, so keep the vault on a local disk.
- The lease is the only guard against two folder writers. GitHub also refuses a commit on an older head (`expectedHeadOid`).

## GitHub

- GraphQL reports a rate limit with HTTP 200, so read the errors in the body.
- GitHub refuses a commit above about 45 MB. `VAULT_FILE_BYTES` is lower, because the Worker has 128 MB of memory.
