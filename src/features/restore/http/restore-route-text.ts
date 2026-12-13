import { byteSize } from "../../../core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../../core/contract/job-contract.ts";
import {
  COPY_RESTORE_PHASES,
  RESTORE_ANCHOR_BYTES,
  RESTORE_REFUSALS,
  RESTORE_SETTLE_MS,
  RUN_COUNTS,
} from "../../../core/contract/restore-contract.ts";
import type { RunningPhase } from "../../../core/contract/restore-contract.ts";
import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import { codeList } from "../../../http/openapi.ts";

const PHASE_WORK = {
  check:
    "reads the whole zip first (a refusal shows in `GET /api/restore` as `failed` with a `failure` code, deletes the parts and writes nothing to the library)",
  tables:
    "restores the records in foreign key order, one bounded unit after another, and keeps the ids of the zip",
  files: `puts the stored files back, after waiting up to ${String(RESTORE_SETTLE_MS / MINUTE_MS)} minutes from the last update of an older Restore that may have written files and deleting any file left under \`items/\``,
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
  topicRows:
    "counted gives separate counts of restored Items and Log entries whose Topic was absent from the zip. Combined gives a single count of references when the Restore recorded references before insertion",
  missingFiles: "the file names that rows hold and the zip has no usable entry for",
  keptHighlights: `the Highlights that keep the status they were exported with, because the text to anchor them in was missing or above ${byteSize(RESTORE_ANCHOR_BYTES)}`,
} satisfies Readonly<Record<keyof typeof RUN_COUNTS, string>>;

const UNFINISHED_MEANING =
  "`recorded` when the zip names each item that had an open job when the export read it, with `items` their number, each restored with Try again, or `unrecorded` when the zip does not name them: a positive `items` is the count the zip reports, and `items` of 0 means the zip does not say whether any item had unfinished work. The restore starts no fetch and no Provider call for an item the zip names. It is known only when the restore is done";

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
  "The library holds Items, Topics, Tags, Log entries, Proposals, Pins or Import cursors, so nothing can be restored into it.";

export const OPEN =
  "Another restore is waiting for its upload or holds the library: it is running, or it failed after it wrote records.";

export const PAST_UPLOAD = {
  error: "The restore is past its upload",
  code: "not-uploading" as const,
};

export const FINISHED = {
  error: "The restore is done, so there is nothing to cancel",
  code: "finished" as const,
};

export const NOT_RESUMABLE = {
  error: "The restore did not give up, or its cancel is running",
  code: "not-resumable" as const,
};

export const SUPERSEDED = {
  error: "A newer restore exists, so only that one can be cancelled or resumed",
  code: "superseded" as const,
};

export const STATUS_DESCRIPTION = `The newest restore, or \`{ "state": "none" }\`. \`libraryEmpty\` is true when the library holds no Item, Topic, Tag, Log entry, Proposal, Pin or Import cursor; a restore can start only then, and only while no other restore is open, which means it waits for its upload or holds the library. \`database\` is the library the Instance holds now, as in GET /api/session; it changes when a restore inserts its first records and again when it finishes (a cancel keeps it), so the browser that runs the restore sends it in \`threadsift-database\` from then on. \`uploading\` lists the \`received\` parts, so a client that reloaded sends the missing ones. \`running\` carries the \`phase\` (${PHASE_NAMES}) and the counts ${COUNTS}. While files wait for an older restore, \`fileWait\` gives the deadline \`until\` in Unix milliseconds and \`minutesLeft\` rounded up. Otherwise \`fileWait\` is null. \`cancelling\` has no counts. \`done\` carries the same counts and \`unfinished\` (${UNFINISHED_MEANING}). \`failed\` carries a \`failure\` word: a refusal code (${REFUSAL_NAMES}), or \`gave-up\` (a unit failed ${String(MAX_ATTEMPTS)} times). \`holdsLibrary\` is true while the failed run still holds the library: after \`gave-up\`, or after a refusal that came once records were written; the library then takes no Paste and no second upload until the run is resumed or cancelled. \`cancelFailed\` is true when the failed run was a cancel. \`resumable\` is true for \`gave-up\` of a run that was not a cancel, while every part of the zip is still stored. A refusal leaves no part to resume from: its parts are deleted, at once or later by the restore sweep. \`cancelled\` has no counts.`;

export const START_DESCRIPTION = `The restore was waiting for its start, the library is still empty and every part has arrived, so it is \`running\` in its \`check\` phase. Jobs go through the phases ${PHASES} \`POST /api/items\` and \`POST /api/items/batch\` answer 503 while it holds the library: while it runs, and while it is \`failed\` with \`gave-up\` or failed after it wrote records, until it is resumed or cancelled.`;

export const PARTS_MISSING = {
  error: "Some parts of the upload have not arrived",
  code: "incomplete-upload" as const,
};

export const TOO_MANY_ENTRIES = {
  error: "The zip lists more entries than this install target restores",
  code: "too-many-entries" as const,
};

export const PARTS_GONE = {
  error: "Some parts of the upload are gone",
  code: "incomplete-upload" as const,
};

export const WRONG_PARTS = "`parts` is not `bytes` divided by `partBytes`, rounded up.";
