import { byteSize } from "../../../core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../../core/contract/job-contract.ts";
import {
  COPY_RESTORE_PHASES,
  RESTORE_ANCHOR_BYTES,
  RESTORE_REFUSALS,
  RUN_COUNTS,
} from "../../../core/contract/restore-contract.ts";
import type { RunningPhase } from "../../../core/contract/restore-contract.ts";
import { codeList } from "../../../http/openapi.ts";

const PHASE_WORK = {
  check:
    "reads the whole zip first (a refusal shows in `GET /api/restore` as `failed` with a `failure` code, deletes the parts and writes nothing to the library)",
  tables:
    "restores the records in foreign key order, one bounded unit after another, and keeps the ids of the zip",
  files: "puts the stored files back",
  search: "rebuilds the search index",
  highlights: "anchors each Highlight again in the restored text",
  finish:
    "sets each table's id counter and queues missing Digests and Topic overviews when a Provider is saved",
} satisfies Readonly<Record<RunningPhase, string>>;

const COUNT_MEANING = {
  queuedDigests: "the Digest jobs queued when the restore finished",
  restored: "the rows restored, for each table",
  dropped:
    "the rows left out, for each table, because a row had no parent row in the zip or repeated the key of an earlier row",
  files: "the stored files put back",
  missingFiles: "the file names that rows hold and the zip has no usable entry for",
  keptHighlights: `the Highlights that keep the status they were exported with, because the text to anchor them in was missing or above ${byteSize(RESTORE_ANCHOR_BYTES)}`,
} satisfies Readonly<Record<keyof typeof RUN_COUNTS, string>>;

const UNFINISHED_MEANING =
  "the number of items that had an open job when the export read them, each restored with Try again. The restore starts no fetch and no Provider call for such an item. It is known only when the restore is done";

const PHASE_NAMES = codeList(COPY_RESTORE_PHASES);

const REFUSAL_NAMES = codeList(RESTORE_REFUSALS);

export const LEAK =
  " A leaked agent token must not write a whole library, so no scope opens this route.";

const PHASES = `${PHASE_NAMES} in this order. ${COPY_RESTORE_PHASES.map((phase) => `\`${phase}\` ${PHASE_WORK[phase]}.`).join(" ")}`;

const COUNT_ORDER = Object.keys(RUN_COUNTS);

const COUNTS = Object.entries(COUNT_MEANING)
  .toSorted(([first], [second]) => COUNT_ORDER.indexOf(first) - COUNT_ORDER.indexOf(second))
  .map(([name, meaning]) => `\`${name}\` (${meaning})`)
  .join(", ");

export const LIBRARY_NOT_EMPTY =
  "The library holds Items, Topics, Tags, Log entries, Proposals, Pins, Import cursors or the bookmark window of the Threadsift bot, so nothing can be restored into it.";

export const LIBRARY_HOLDS_RECORDS = {
  error: LIBRARY_NOT_EMPTY,
  code: "library-not-empty" as const,
};

export const OPEN =
  "Another restore is waiting for its upload or holds the library: it is running, paused or cancelling, its cancel stopped, or it failed after it wrote records.";

export const OLDER_VERSION = {
  error: "An older version of Threadsift started this restore. Cancel it and upload the zip again.",
  code: "older-version" as const,
};

export const PAST_UPLOAD = {
  error: "The restore is past its upload",
  code: "not-uploading" as const,
};

export const FINISHED = {
  error: "The restore is done, so there is nothing to cancel",
  code: "finished" as const,
};

export const NOT_RESUMABLE = {
  error: "The restore is not paused",
  code: "not-resumable" as const,
};

export const SUPERSEDED = {
  error: "A newer restore exists, so only that one can be cancelled or resumed",
  code: "superseded" as const,
};

export const STATUS_DESCRIPTION = `The newest restore, or \`{ "state": "none" }\`. \`libraryEmpty\` is true when the library holds no Item, Topic, Tag, Log entry, Proposal, Pin or Import cursor and no bookmark window of the Threadsift bot; a restore can start only then, and only while no other restore is open, which means it waits for its upload or holds the library. \`database\` is the library the Instance holds now, as in GET /api/session; it changes when a restore inserts its first records and again when it finishes (a cancel keeps it), so the browser that runs the restore sends it in \`threadsift-database\` from then on. \`uploading\` lists the \`received\` parts, so a client that reloaded sends the missing ones. \`running\` carries the \`phase\` (${PHASE_NAMES}) and the counts ${COUNTS}. \`cancelling\` has no counts. \`done\` carries the same counts and \`unfinished\` (${UNFINISHED_MEANING}). \`paused\` is a run that stopped after a unit failed ${String(MAX_ATTEMPTS)} times. It holds the library until it is resumed or cancelled, and \`resumable\` is true while every part of the zip is still stored. \`cancel-failed\` is a cancel that stopped the same way. It holds the library, and a cancel again continues it. \`failed\` is a refusal of the zip and carries a \`failure\` code (${REFUSAL_NAMES}). \`holdsLibrary\` is true while the failed run still holds the library, after a refusal that came once records were written; the library then takes no Paste and no second upload until the run is cancelled. A refusal leaves no part to resume from: its parts are deleted, at once or later by the restore sweep. \`cancelled\` has no counts. \`older-version\` is an open restore that an older version of Threadsift started. It cannot continue: it takes no part, start or resume, and no job writes for it. Cancel it, then upload the zip again.`;

export const START_DESCRIPTION = `The restore was waiting for its start, the library is still empty and every part has arrived, so it is \`running\` in its \`check\` phase. Jobs go through the phases ${PHASES} \`POST /api/items\` and \`POST /api/items/batch\` answer 503 while it holds the library: while it is running, paused, cancelling or \`cancel-failed\`, and while it is \`failed\` after it wrote records, until it is resumed or cancelled.`;

export const PARTS_MISSING = {
  error: "A part is missing or changed while Restore checked the upload",
  code: "incomplete-upload" as const,
};

export const TOO_MANY_ENTRIES = {
  error: "The zip lists more entries than this install target restores",
  code: "too-many-entries" as const,
};

export const RESUME_WITHOUT_PARTS =
  "`code` is `incomplete-upload`: the zip's parts are past the 24 hours they are kept for a resume, measured at the newest sweep, or a part is gone, so the restore cannot continue. Cancel it and upload the zip again.";

export const PARTS_GONE = {
  error: "Some parts of the upload are gone",
  code: "incomplete-upload" as const,
};

export const WRONG_PARTS = "`parts` is not `bytes` divided by `partBytes`, rounded up.";
