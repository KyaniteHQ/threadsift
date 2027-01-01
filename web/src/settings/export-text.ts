import { INSTALL_TARGETS } from "../../../src/core/contract/access-contract.ts";
import type { InstallTarget } from "../../../src/core/contract/access-contract.ts";
import { EXPORT_KEEP_MS } from "../../../src/core/contract/export-contract.ts";
import type {
  ExportStatus,
  ShownExportFailure,
} from "../../../src/core/contract/export-contract.ts";
import { groupedNumber } from "../../../src/core/contract/format.ts";
import { MAX_ATTEMPTS } from "../../../src/core/contract/job-contract.ts";
import {
  RESTORE_DIRECTORY_BYTES,
  RESTORE_MAX_BYTES,
  RESTORE_DIRECTORY_ENTRIES,
  restoringTargets,
} from "../../../src/core/contract/restore-contract.ts";
import { HOUR_MS } from "../../../src/core/contract/time-units.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";

export const EXPORT_TEXT = {
  partTitle: "Export",
  help: `Exports the whole library as one zip: items, comments, saved images, digests, topics, tags, highlights and notes. Run it when no import is active. Finished exports are deleted after ${String(EXPORT_KEEP_MS / HOUR_MS)} hours. The zip isn’t encrypted. Opening saved page text in a viewer that renders raw HTML could run code from that page.`,
  loadFailed: "Couldn’t load the export status. Reload the page.",
  start: "Start export",
  starting: "Starting…",
  stop: "Stop export",
  stopping: "Stopping…",
  remove: "Delete export",
  removing: "Deleting…",
  download: "Download",
  downloading:
    "Your browser shows the download’s progress. An interrupted download has to start over.",
  refused:
    "No instance can restore this zip, because it holds something a restore doesn’t take. This is usually a very long repository description. Delete the item, then export again.",
  incomplete:
    "A restore of this zip leaves out a saved text or image, because its file is missing or too large. Paste the item’s link again, or save its page again with the browser extension, then export again. If this message stays, delete the item.",
  running: "Exporting…",
  ready: "Export ready",
  startFailed:
    "Couldn’t confirm whether the export started. Its status appears here if it did. Otherwise try again.",
  pendingInput:
    "This zip includes a digest or a page from your browser that Threadsift hadn’t finished adding.",
  startRestoring:
    "Couldn’t start the export during a restore. Try again after it finishes, or press Resume restore or Cancel restore if it stopped.",
  stopFailed: "Couldn’t confirm whether the export stopped. If it’s still running, try again.",
  removeFailed:
    "Couldn’t confirm whether the export was deleted. Reload the page to check, or try again.",
} as const;

const PROGRESS = { one: "1 file, {size} so far", many: "{count} files, {size} so far" } as const;

const READY_DETAIL = { one: "1 file, {size}", many: "{count} files, {size}" } as const;

const OPEN_ONE =
  "1 item had unfinished work when it was exported. A restore doesn’t run that work again, so look for Try again on the item.";

const OPEN_MANY =
  "{count} items had unfinished work when they were exported. A restore doesn’t run that work again, so look for Try again on those items.";

const RESTORE_LIMITS =
  "A restore takes a zip of up to {bytes}, with up to {container} files in a container or {cloudflare} on Cloudflare.";

const OVER_BYTES =
  "This zip is larger than the {bytes} a restore takes, so no instance can restore it. A restore also takes up to {container} files in a container or {cloudflare} on Cloudflare.";

const OVER_DIRECTORY =
  "The list of files in this zip is larger than the {directory} a restore takes, so no instance can restore it.";

const CONTAINER_ONLY = "Only an instance in a container can restore this zip.";

const NO_RESTORE = "No instance can restore this zip.";

const WORKER_DOWNLOAD = "On Cloudflare, downloading a zip this large hasn’t been tested.";

const FAILURE_TEXT = {
  "gave-up": `The export failed after ${String(MAX_ATTEMPTS)} tries on one step. Press Start export to run it from the beginning.`,
  "record-refused":
    "The export stopped because one item holds a saved page that a restore could not read back.",
  "library-busy":
    "The export stopped because the library kept changing while it ran. Wait until imports and digests have finished, then press Start export.",
  "x-post-removed":
    "The export was deleted because it included a post X required Threadsift to remove. Copies you already downloaded still hold it. You can start a new export without it.",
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

export function byteLabel(bytes: number): string {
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

export function openItemsLabel(count: number): string | null {
  return count === 0 ? null : plural(count, OPEN_ONE, OPEN_MANY);
}

type ReadyExport = Extract<ExportStatus, { state: "ready" }>;

function oversizeVerdict(
  { zipBytes, directoryBytes }: Readonly<Pick<ReadyExport, "zipBytes" | "directoryBytes">>,
  limits: Readonly<{ bytes: string; container: string; cloudflare: string }>,
  targets: ReadonlyArray<InstallTarget>,
): ReadonlyArray<string> {
  if (zipBytes > RESTORE_MAX_BYTES) return [filled(OVER_BYTES, limits)];

  if (directoryBytes > RESTORE_DIRECTORY_BYTES) {
    return [filled(OVER_DIRECTORY, { directory: byteLabel(RESTORE_DIRECTORY_BYTES) })];
  }

  return [
    filled(RESTORE_LIMITS, limits),
    targets.includes("container") ? CONTAINER_ONLY : NO_RESTORE,
  ];
}

export function oversizeLabel({
  entries,
  zipBytes,
  directoryBytes,
}: Readonly<Pick<ReadyExport, "entries" | "zipBytes" | "directoryBytes">>): string | null {
  const targets = restoringTargets({ bytes: zipBytes, entries, directoryBytes });

  if (targets.length === INSTALL_TARGETS.length) return null;

  const limits = {
    bytes: byteLabel(RESTORE_MAX_BYTES),
    container: groupedNumber(RESTORE_DIRECTORY_ENTRIES.container),
    cloudflare: groupedNumber(RESTORE_DIRECTORY_ENTRIES.cloudflare),
  };

  return [...oversizeVerdict({ zipBytes, directoryBytes }, limits, targets), WORKER_DOWNLOAD].join(
    " ",
  );
}

export function failureLabel(failure: ShownExportFailure): string {
  return FAILURE_TEXT[failure];
}
