import { INSTALL_TARGETS } from "../../src/core/contract/access-contract.ts";
import { EXPORT_KEEP_MS } from "../../src/core/contract/export-contract.ts";
import type { ShownExportFailure } from "../../src/core/contract/export-contract.ts";
import { groupedNumber } from "../../src/core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../src/core/contract/job-contract.ts";
import {
  RESTORE_MAX_BYTES,
  restoreDirectoryLimits,
  restoringTargets,
} from "../../src/core/contract/restore-contract.ts";
import { HOUR_MS } from "../../src/core/contract/time-units.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";

export const EXPORT_TEXT = {
  sectionTitle: "Backup",
  intro: `Exports the whole library as one zip: items, comments, saved images, digests, topics, tags, highlights, notes and the log. Run it when no import is active. Finished exports are deleted after ${String(EXPORT_KEEP_MS / HOUR_MS)} hours.`,
  caution:
    "The zip isn’t encrypted. Opening saved page text in a viewer that renders raw HTML could run code from that page.",
  loadFailed: "Couldn’t load the export status. Reload the page.",
  start: "Start export",
  starting: "Starting…",
  stop: "Stop export",
  stopping: "Stopping…",
  remove: "Delete export",
  removing: "Deleting…",
  download: "Download",
  downloading:
    "Your browser shows the download’s progress. A download that breaks off has to start again from the beginning.",
  running: "Exporting…",
  ready: "Export ready",
  startFailed: "Couldn’t start the export. Try again.",
  pendingInput:
    "This zip holds a digest or a page from your browser that wasn’t published yet. An older release of Threadsift can’t restore this zip.",
  startRestoring:
    "Couldn’t start the export during a restore. Try again after it finishes, or use Resume restore or Cancel restore if it stopped.",
  stopFailed: "Couldn’t stop the export. It may still be running. Try again.",
  removeFailed: "Couldn’t delete the export. Try again.",
} as const;

const PROGRESS = { one: "1 file, {size} so far", many: "{count} files, {size} so far" } as const;

const READY_DETAIL = { one: "1 file, {size}", many: "{count} files, {size}" } as const;

const OPEN_ONE =
  "1 item had unfinished work when it was exported. A restore doesn’t run that work again, so look for Try again on the item. An older release of Threadsift can’t restore this zip.";

const OPEN_MANY =
  "{count} items had unfinished work when they were exported. A restore doesn’t run that work again, so look for Try again on those items. An older release of Threadsift can’t restore this zip.";

const OPEN_UNKNOWN = "This zip doesn’t say whether any item had unfinished work.";

const OPEN_UNNAMED_ONE =
  "1 item had unfinished work when it was exported. This zip doesn’t say which item.";

const OPEN_UNNAMED_MANY =
  "{count} items had unfinished work when they were exported. This zip doesn’t say which items.";

const CHANGED_ONE =
  "This zip may be missing a late change to 1 item. To export its latest version, delete this export and start a new one.";

const CHANGED_MANY =
  "This zip may be missing late changes to {count} items. To export their latest versions, delete this export and start a new one.";

const RESTORE_LIMITS =
  "A restore takes a zip of up to {bytes}, with up to {container} files in a container or {cloudflare} on Cloudflare.";

const OVER_BYTES =
  "This zip is larger than the {bytes} a restore takes, so no instance can restore it. A restore also takes up to {container} files in a container or {cloudflare} on Cloudflare.";

const CONTAINER_ONLY = "Only an instance in a container can restore this zip.";

const NO_RESTORE = "No instance can restore this zip.";

const WORKER_DOWNLOAD = "On Cloudflare, downloading a zip this large hasn’t been tested.";

const FAILURE_TEXT = {
  "gave-up": `The export failed after ${String(MAX_ATTEMPTS)} tries on one step. Start export runs it from the beginning.`,
  "list-changed": "The export stopped because this instance was updated while it ran.",
  "record-refused":
    "The export stopped because one item holds a saved page that a restore could not read back. The log line export-record-refused names that item and the reason.",
  "replacement-refused":
    "The export stopped because items that changed while it ran could not be added in a form a restore reads back. The log line export-replacement-refused names the reason and, when one item caused it, that item.",
  "x-post-removed":
    "The export was deleted because it included a post X required Threadsift to remove. Copies you already downloaded and the vault mirror’s Git history still hold it, but you can start a new export without it.",
} as const satisfies Record<ShownExportFailure, string>;

const UNITS = ["B", "kB", "MB", "GB", "TB"] as const;

const TENTH = 10;

const STEP = 1000;

function rounded(value: number): number {
  return Math.round(value * TENTH) / TENTH;
}

function scaled(value: number, unit: number): string {
  if (unit < UNITS.length - 1 && rounded(value) >= STEP) return scaled(value / STEP, unit + 1);

  return `${unit === 0 ? String(value) : rounded(value).toFixed(1)} ${UNITS[unit] ?? "B"}`;
}

function byteLabel(bytes: number): string {
  return scaled(bytes, 0);
}

function sizedLabel(
  texts: Readonly<{ one: string; many: string }>,
  entries: number,
  bytes: number,
): string {
  return plural(entries, texts.one, texts.many, { size: byteLabel(bytes) });
}

export function progressLabel(entries: number, bytes: number): string {
  return sizedLabel(PROGRESS, entries, bytes);
}

export function readyDetailLabel(entries: number, bytes: number): string {
  return sizedLabel(READY_DETAIL, entries, bytes);
}

export function openItemsLabel(count: number, named: boolean): string | null {
  if (count === 0) return named ? null : OPEN_UNKNOWN;

  return named
    ? plural(count, OPEN_ONE, OPEN_MANY)
    : plural(count, OPEN_UNNAMED_ONE, OPEN_UNNAMED_MANY);
}

export function changedItemsLabel(count: number | null): string | null {
  return count === null || count === 0 ? null : plural(count, CHANGED_ONE, CHANGED_MANY);
}

export function oversizeLabel(entries: number, zipBytes: number): string | null {
  const targets = restoringTargets({ bytes: zipBytes, entries });

  if (targets.length === INSTALL_TARGETS.length) return null;

  const limits = {
    bytes: byteLabel(RESTORE_MAX_BYTES),
    container: groupedNumber(restoreDirectoryLimits("container").entries),
    cloudflare: groupedNumber(restoreDirectoryLimits("cloudflare").entries),
  };
  const verdict =
    zipBytes > RESTORE_MAX_BYTES
      ? [filled(OVER_BYTES, limits)]
      : [
          filled(RESTORE_LIMITS, limits),
          targets.includes("container") ? CONTAINER_ONLY : NO_RESTORE,
        ];

  return [...verdict, WORKER_DOWNLOAD].join(" ");
}

export function failureLabel(failure: ShownExportFailure): string {
  return FAILURE_TEXT[failure];
}
