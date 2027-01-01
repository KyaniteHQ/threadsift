import { byteSize, groupedNumber } from "../../../src/core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../../src/core/contract/job-contract.ts";
import { RESTORE_PART_BYTES } from "../../../src/core/contract/limits.ts";
import type {
  RestoreErrorCode,
  RestoreRefusal,
  RestoreStatus,
  RunningPhase,
} from "../../../src/core/contract/restore-contract.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";

export const RESTORE_TEXT = {
  partTitle: "Restore",
  help: "Upload an export zip to restore every library record, saved image and post text file. A restore works only on an empty library.",
  waitingLinks:
    "Remove the links that wait under the paste box first. A restore works only on an empty library.",
  choose: "Choose export zip",
  uploadingButton: "Uploading…",
  uploadProgress: "Upload progress",
  wrongFile: "That file isn’t the zip you started uploading. Choose the same zip.",
  unknownFile:
    "This browser doesn’t know which zip started this upload. Press Cancel restore, then choose the zip again.",
  uploadFailed: "Couldn’t upload a part of the zip. Choose the same zip to continue.",
  proxyLimit: `The proxy in front of Threadsift refuses uploads of this size. Allow request bodies of ${byteSize(RESTORE_PART_BYTES)} there, then choose the same zip to continue.`,
  checking: "Checking the zip…",
  running: "Restoring…",
  done: "Restore finished",
  enterAgain:
    "The zip holds no saved key or token, no owner key and no agent tokens. This instance keeps its owner key and any saved provider. You can add a provider and create agent tokens in Settings.",
  loadFailed: "Couldn’t load the restore status. Reload the page.",
  failed:
    "Couldn’t confirm whether the restore started. Its status appears here if it did. Otherwise choose the zip again.",
  cancel: "Cancel restore",
  cancelling: "Cancelling…",
  cancellingStatus: "Removing restored records and files…",
  cancelled: "Restore cancelled. The library is empty again and ready for a new restore.",
  cancelledKept:
    "Restore cancelled. The library isn’t empty, so it stays as it is. A new restore needs an empty library.",
  resume: "Resume restore",
  resuming: "Resuming…",
  cancelFailed:
    "Couldn’t confirm whether the restore was cancelled. Its status appears here. Try again if it didn’t change.",
  resumeFailed:
    "Couldn’t confirm whether the restore resumed. Its status appears here. Try again if it didn’t change.",
} as const;

const UPLOADING_ONE = "Uploading: {done} of 1 part sent…";

const UPLOADING_MANY = "Uploading: {done} of {count} parts sent…";

const INTERRUPTED_ONE =
  "The upload stopped with {done} of 1 part received. Choosing the same zip again sends only what’s missing.";

const INTERRUPTED_MANY =
  "The upload stopped with {done} of {count} parts received. Choosing the same zip again sends only what’s missing.";

const PHASE_TEXT = {
  check: RESTORE_TEXT.checking,
  tables: "Restoring records…",
  files: "Restoring files…",
  search: "Rebuilding search…",
  highlights: "Checking highlights…",
  finish: "Finishing…",
} as const satisfies Record<RunningPhase, string>;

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

const REFUSAL_TEXT = {
  "incomplete-upload":
    "Not every part of the zip arrived. Nothing was restored. Choose the same zip to upload it again.",
  "not-a-zip": "That file isn’t an export zip. Nothing was restored.",
  "too-many-entries":
    "This zip lists more files than this instance can restore. Nothing was restored.",
  "unsupported-compression":
    "The zip is compressed, but export zips are uncompressed. Nothing was restored. Choose the export zip as downloaded.",
  "bad-entry-name": "A file name inside the zip isn’t allowed. Nothing was restored.",
  "no-manifest": "The zip is missing threadsift.json. Nothing was restored.",
  format:
    "The zip isn’t in the export format, or a record file in it is damaged. Nothing was restored.",
  "other-release":
    "This zip was made by another release of Threadsift. Nothing was restored. Restore it with the release that made it, then update that instance.",
  "other-build":
    "The zip was made by a Threadsift release that stores different fields than this instance. Nothing was restored.",
  "unknown-table":
    "The zip holds a kind of data this instance doesn’t recognize. Nothing was restored.",
  "unknown-column": "The zip holds a field this instance doesn’t recognize. Nothing was restored.",
  "missing-column":
    "A record in the zip is missing a field this instance needs. Nothing was restored.",
  crc: "A file inside the zip is damaged. Nothing was restored.",
  "library-not-empty":
    "This instance already holds items or waiting links. A restore needs an empty library.",
  "restore-open":
    "Another restore is waiting for an upload, running, or stopped after a failed step. Reload the page to finish or cancel it first.",
  "not-uploading": "This restore no longer takes an upload. Check the restore status.",
} as const satisfies Record<RestoreErrorCode, string>;

const GAVE_UP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times. Some records are already restored. Resume restore continues from the last finished step. Cancel restore removes those records.`;

const CANCEL_STOPPED = `Cancelling stopped after a step failed ${String(MAX_ATTEMPTS)} times. Some restored records remain in the library. Press Cancel restore again to continue removing them.`;

const GAVE_UP_NO_ZIP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times, with some records already restored. It can’t be resumed. Press Cancel restore to remove those records, then choose the zip again.`;

const GAVE_UP_EMPTY = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times. The library is still empty. Resume restore tries again from the last finished step. Cancel restore ends the restore so you can choose the zip again.`;

const GAVE_UP_EMPTY_NO_ZIP = `The restore stopped after a step failed ${String(MAX_ATTEMPTS)} times, and the library is still empty. It can’t be resumed. Press Cancel restore to clear it, then choose the zip again.`;

const OTHER_RELEASE_HELD =
  "The restore stopped because this instance runs a different Threadsift release from the one that made the zip. Nothing new can be saved until you cancel it. Press Cancel restore to remove what was written. To use the zip, restore it with the release that made it, then update that instance.";

const OTHER_BUILD_HELD =
  "The restore stopped because the zip was made by a Threadsift release that stores different fields than this instance. Nothing new can be saved until you cancel it. Press Cancel restore to remove what was written, then restore an export made with this release.";

function heldRefusalLabel(failure: RestoreRefusal): string {
  switch (failure) {
    case "other-release":
      return OTHER_RELEASE_HELD;
    case "other-build":
      return OTHER_BUILD_HELD;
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
    default:
      return failure satisfies never;
  }
}

export function refusalLabel(code: RestoreErrorCode): string {
  return REFUSAL_TEXT[code];
}

function pausedLabel({
  resumable,
  libraryEmpty,
}: Readonly<
  Pick<Extract<RestoreStatus, { state: "paused" }>, "resumable" | "libraryEmpty">
>): string {
  if (libraryEmpty) return resumable ? GAVE_UP_EMPTY : GAVE_UP_EMPTY_NO_ZIP;

  return resumable ? GAVE_UP : GAVE_UP_NO_ZIP;
}

export function failureLabel(view: Readonly<RestoreStatus>): string | null {
  switch (view.state) {
    case "paused":
      return pausedLabel(view);
    case "cancel-failed":
      return CANCEL_STOPPED;
    case "failed":
      return view.holdsLibrary ? heldRefusalLabel(view.failure) : REFUSAL_TEXT[view.failure];
    case "none":
    case "uploading":
    case "running":
    case "cancelling":
    case "done":
    case "cancelled":
      return null;
    default:
      return view satisfies never;
  }
}

export function uploadingLabel(sent: number, parts: number): string {
  return plural(parts, UPLOADING_ONE, UPLOADING_MANY, { done: groupedNumber(sent) });
}

export function interruptedLabel(received: number, parts: number): string {
  return plural(parts, INTERRUPTED_ONE, INTERRUPTED_MANY, { done: groupedNumber(received) });
}

export function runningLabel({
  phase,
}: Readonly<Extract<RestoreStatus, { state: "running" }>>): string {
  return PHASE_TEXT[phase];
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

export function openItemsLabel(items: number): string | null {
  return items === 0 ? null : plural(items, RECORDED_ONE, RECORDED_MANY);
}

export function droppedLabel(dropped: number): string {
  return plural(dropped, DROPPED_ONE, DROPPED_MANY);
}

export function missingFilesLabel(missing: number): string {
  return plural(missing, MISSING_FILES_ONE, MISSING_FILES_MANY);
}
