import { groupedNumber } from "../../src/core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../src/core/contract/job-contract.ts";
import type {
  RestoreErrorCode,
  RestoreFailure,
  RestoreRefusal,
  RestoreStatus,
  RunningPhase,
} from "../../src/core/contract/restore-contract.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";

export const RESTORE_TEXT = {
  lede: "Upload an export zip to restore every library record, saved image and post text file. A restore works only on an empty library.",
  choose: "Choose export zip",
  uploadingButton: "Uploading…",
  uploadProgress: "Upload progress",
  wrongFile: "That file isn’t the zip you started uploading. Choose the same zip.",
  uploadFailed: "Couldn’t upload a part of the zip. Choose the same zip to continue.",
  checking: "Checking the zip…",
  running: "Restoring…",
  waitingStatus: "Waiting to restore files…",
  done: "Restore finished",
  enterAgain:
    "The zip holds no provider key, owner key or agent tokens. This instance keeps its owner key and any saved provider. You can add a provider and create agent tokens in Settings.",
  loadFailed: "Couldn’t load the restore status. Reload the page.",
  failed: "Couldn’t upload the zip or start the restore. Try again.",
  cancel: "Cancel restore",
  cancelling: "Cancelling…",
  cancellingStatus: "Removing restored records and files…",
  cancelled: "Restore cancelled. The library is empty again and ready for a new restore.",
  cancelledKept:
    "Restore cancelled. The library isn’t empty, so it stays as it is. A new restore needs an empty library.",
  resume: "Resume restore",
  resuming: "Resuming…",
  cancelFailed: "Couldn’t cancel the restore. Try again.",
  resumeFailed: "Couldn’t resume the restore. Try again.",
} as const;

const UPLOADING_ONE = "Uploading: {done} of 1 part sent…";

const UPLOADING_MANY = "Uploading: {done} of {count} parts sent…";

const INTERRUPTED_ONE =
  "The upload stopped with {done} of 1 part received. Choose the same zip again to send what’s missing.";

const INTERRUPTED_MANY =
  "The upload stopped with {done} of {count} parts received. Choose the same zip again to send what’s missing.";

const PHASE_TEXT = {
  check: RESTORE_TEXT.checking,
  tables: "Restoring records…",
  files: "Restoring files…",
  search: "Rebuilding search…",
  highlights: "Checking highlights…",
  finish: "Finishing…",
} as const satisfies Record<RunningPhase, string>;

const FILE_WAIT_ONE =
  "The wait has up to {minutes} minute left. An earlier restore may still be writing files.";

const FILE_WAIT_MANY =
  "The wait has up to {minutes} minutes left. An earlier restore may still be writing files.";

const SO_FAR = "{records} so far";

const DONE_ONE_RECORD = "1 item (1 record total)";

const DONE_ONE = "1 item ({records} records total)";

const DONE_MANY_ONE_RECORD = "{count} items (1 record total)";

const DONE_MANY = "{count} items ({records} records total)";

const DROPPED_ONE =
  "{count} record was left out. It repeated an earlier one or belonged to a record missing from the zip.";

const DROPPED_MANY =
  "{count} records were left out. Each repeated an earlier one or belonged to a record missing from the zip.";

const MISSING_FILES_ONE =
  "{count} file was missing from the zip. The reader links a missing image to its original web address. An item missing its post text file has no post text.";

const MISSING_FILES_MANY =
  "{count} files were missing from the zip. The reader links missing images to their original web addresses. Items missing their post text file have no post text.";

const RECORDED_ONE =
  "1 item had unfinished work when the zip was made. The restore didn’t run that work again. Look for Try again on the item.";

const RECORDED_MANY =
  "{count} items had unfinished work when the zip was made. The restore didn’t run that work again. Look for Try again on those items.";

const UNRECORDED_ONE =
  "The zip counts 1 item with unfinished work but doesn’t say which item or which work. If you know which link needs another read, paste it again.";

const UNRECORDED_MANY =
  "The zip counts {count} items with unfinished work but doesn’t say which items or which work. If you know which links need another read, paste them again.";

const UNRECORDED_NONE =
  "The zip doesn’t say whether any item had unfinished work. If you know which link needs another read, paste it again.";

const REFUSAL_TEXT = {
  "incomplete-upload":
    "Not every part of the zip arrived. Nothing was restored. Choose the same zip to upload it again.",
  "not-a-zip": "That file isn’t an export zip. Nothing was restored.",
  "too-many-entries":
    "The export zip is valid but holds more files than this instance can restore. The upload was deleted, so nothing was restored.",
  "unsupported-compression":
    "The zip is compressed, but export zips are uncompressed. Nothing was restored. Choose the export zip as downloaded.",
  "bad-entry-name": "A file name inside the zip isn’t allowed. Nothing was restored.",
  "no-manifest": "The zip is missing threadsift.json. Nothing was restored.",
  format:
    "The zip isn’t in the export format, or a record file in it is damaged. Nothing was restored.",
  "other-release": "The zip was made by another release of Threadsift. Nothing was restored.",
  "unknown-table":
    "The zip holds a kind of data this instance doesn’t recognize. Nothing was restored.",
  "unknown-column": "The zip holds a field this instance doesn’t recognize. Nothing was restored.",
  "missing-column":
    "A record in the zip is missing a field this instance needs. Nothing was restored.",
  crc: "A file inside the zip is damaged. Nothing was restored.",
  "library-not-empty":
    "This instance already holds items or other library records. A restore needs an empty library.",
  "restore-open":
    "Another restore is waiting for an upload, running, or stopped after a failed step. Reload the page to finish or cancel it first.",
  "not-uploading":
    "The restore is already past its upload. This attempt stopped. Check the restore status.",
  "vault-busy":
    "The vault mirror is still writing. Wait a moment, then choose the same zip again to start the restore.",
} as const satisfies Record<RestoreErrorCode, string>;

const GAVE_UP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times. Some records are already restored. Resume restore continues from the last finished step. Cancel restore removes those records.`;

const CANCEL_STOPPED = `Cancelling stopped after a step failed ${String(MAX_ATTEMPTS)} times. Some restored records remain in the library. Press Cancel restore again to continue removing them.`;

const GAVE_UP_NO_ZIP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times, with some records already restored. It can’t be resumed. Use Cancel restore to remove those records, then choose the zip again.`;

const GAVE_UP_EMPTY = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times. The library is still empty. Resume restore tries again from the last finished step. Cancel restore ends the restore so you can choose the zip again.`;

const GAVE_UP_EMPTY_NO_ZIP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times, and the library is still empty. It can’t be resumed. Use Cancel restore to clear it, then choose the zip again.`;

const OTHER_RELEASE_HELD =
  "The restore stopped because this instance runs a different Threadsift release from the one that made the zip. Nothing new can be saved until you cancel it. Use Cancel restore to remove what was written, then restore an export made with this release.";

function heldRefusalLabel(failure: RestoreRefusal): string {
  switch (failure) {
    case "other-release":
      return OTHER_RELEASE_HELD;
    case "incomplete-upload":
    case "not-a-zip":
    case "too-many-entries":
    case "unsupported-compression":
    case "bad-entry-name":
    case "no-manifest":
    case "format":
    case "unknown-table":
    case "unknown-column":
    case "missing-column":
    case "crc":
      return REFUSAL_TEXT[failure];
    default: {
      const exhaustive: never = failure;

      return exhaustive;
    }
  }
}

export function refusalLabel(code: RestoreErrorCode): string {
  return REFUSAL_TEXT[code];
}

export function failureLabel(
  failure: RestoreFailure,
  {
    resumable,
    cancelFailed,
    libraryEmpty,
    holdsLibrary,
  }: Readonly<{
    resumable: boolean;
    cancelFailed: boolean;
    libraryEmpty: boolean;
    holdsLibrary: boolean;
  }>,
): string {
  if (failure !== "gave-up") {
    return holdsLibrary ? heldRefusalLabel(failure) : REFUSAL_TEXT[failure];
  }

  if (cancelFailed) return CANCEL_STOPPED;

  if (libraryEmpty) return resumable ? GAVE_UP_EMPTY : GAVE_UP_EMPTY_NO_ZIP;

  return resumable ? GAVE_UP : GAVE_UP_NO_ZIP;
}

export function uploadingLabel(sent: number, parts: number): string {
  return plural(parts, UPLOADING_ONE, UPLOADING_MANY, { done: groupedNumber(sent) });
}

export function interruptedLabel(received: number, parts: number): string {
  return plural(parts, INTERRUPTED_ONE, INTERRUPTED_MANY, { done: groupedNumber(received) });
}

export function runningLabel({
  phase,
  fileWait,
}: Readonly<Extract<RestoreStatus, { state: "running" }>>): string {
  return fileWait === null
    ? PHASE_TEXT[phase]
    : plural(fileWait.minutesLeft, FILE_WAIT_ONE, FILE_WAIT_MANY, {
        minutes: groupedNumber(fileWait.minutesLeft),
      });
}

export function soFarLabel(records: number): string {
  return filled(SO_FAR, { records: groupedNumber(records) });
}

export function doneLabel(items: number, records: number): string {
  if (records === 1) {
    return items === 1
      ? DONE_ONE_RECORD
      : filled(DONE_MANY_ONE_RECORD, { count: groupedNumber(items) });
  }

  return plural(items, DONE_ONE, DONE_MANY, { records: groupedNumber(records) });
}

const QUEUED_ONE = "1 digest queued";
const QUEUED_MANY = "{count} digests queued";

export function queuedDigestsLabel(count: number): string {
  return plural(count, QUEUED_ONE, QUEUED_MANY);
}

export function openItemsLabel({
  kind,
  items,
}: Readonly<Extract<RestoreStatus, { state: "done" }>["unfinished"]>): string | null {
  if (kind === "recorded") return items === 0 ? null : plural(items, RECORDED_ONE, RECORDED_MANY);

  return items === 0 ? UNRECORDED_NONE : plural(items, UNRECORDED_ONE, UNRECORDED_MANY);
}

export function droppedLabel(dropped: number): string {
  return plural(dropped, DROPPED_ONE, DROPPED_MANY);
}

export function missingFilesLabel(missing: number): string {
  return plural(missing, MISSING_FILES_ONE, MISSING_FILES_MANY);
}

const TOPIC_NOTICE = {
  itemOne: "The zip omitted topics. {items} item came back without its topic. Read it in Library.",
  itemMany:
    "The zip omitted topics. {items} items came back without their topics. Read them in Library.",
  logOne: "The zip omitted topics. {logs} log entry came back without its topic. Read it in Log.",
  logMany:
    "The zip omitted topics. {logs} log entries came back without their topics. Read them in Log.",
  bothOneOne:
    "The zip omitted topics. {items} item and {logs} log entry came back without their topics. Read the item in Library and the log entry in Log.",
  bothOneMany:
    "The zip omitted topics. {items} item and {logs} log entries came back without their topics. Read the item in Library and the log entries in Log.",
  bothManyOne:
    "The zip omitted topics. {items} items and {logs} log entry came back without their topics. Read the items in Library and the log entry in Log.",
  bothManyMany:
    "The zip omitted topics. {items} items and {logs} log entries came back without their topics. Read the items in Library and the log entries in Log.",
  totalOne: "The zip held {count} reference to a topic it omitted.",
  totalMany: "The zip held {count} references to topics it omitted.",
};

export function missingTopicLabel(
  topicRows: Readonly<Extract<RestoreStatus, { state: "done" }>["topicRows"]>,
): string | null {
  if (topicRows.kind === "combined") {
    return plural(topicRows.count, TOPIC_NOTICE.totalOne, TOPIC_NOTICE.totalMany);
  }
  const { items, logEntries } = topicRows;
  if (items === 0 && logEntries === 0) return null;
  const itemForm = items === 1 ? "One" : "Many";
  const logForm = logEntries === 1 ? "One" : "Many";
  const template =
    items === 0
      ? TOPIC_NOTICE[`log${logForm}`]
      : logEntries === 0
        ? TOPIC_NOTICE[`item${itemForm}`]
        : TOPIC_NOTICE[`both${itemForm}${logForm}`];
  return filled(template, { items: groupedNumber(items), logs: groupedNumber(logEntries) });
}
