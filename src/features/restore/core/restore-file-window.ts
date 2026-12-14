import { restorableFileOf } from "../../../core/contract/file-references.ts";
import { IMAGE_MAX_BYTES, ITEM_REQUEST_BYTES } from "../../../core/contract/limits.ts";
import { RESTORE_BIND_BYTES, RESTORE_FILE_BYTES } from "../../../core/contract/restore-contract.ts";
import { attemptFolder } from "../../export/core/export-format.ts";
import { extentWith } from "../../export/core/zip-read.ts";
import type { ReadExtent, ZipDirectory, ZipEntry, ZipSource } from "../../export/core/zip-read.ts";
import { repairBytes } from "./named-files.ts";
import type { Named } from "./named-files.ts";
import { PagesSpent, replacedLookup } from "./restore-replaced.ts";
import type { ReplacedLookup } from "./restore-replaced.ts";
import type { Release } from "./restore-source.ts";

const ITEM_FILE_BYTES = {
  image: IMAGE_MAX_BYTES,
  "post-text": ITEM_REQUEST_BYTES,
} as const;

export interface StoredFile {
  readonly entry: ZipEntry;
  readonly key: string;
}

export interface FileWindow {
  readonly stored: ReadonlyArray<StoredFile>;
  readonly missing: ReadonlyArray<Named>;
  readonly last: Named;
}

function restorable(
  directory: Readonly<ZipDirectory>,
  entries: Readonly<ReadonlyMap<string, Readonly<ZipEntry>>>,
  { owner, key }: Readonly<Named>,
  folder: string,
): ZipEntry | null {
  const entry = entries.get(`${directory.root}/${folder}${key}`);
  const file = restorableFileOf(key);

  if (entry === undefined || file === null || file.itemId !== String(owner)) return null;

  return entry.size > ITEM_FILE_BYTES[file.kind] ? null : entry;
}

async function folderOf(lookup: ReplacedLookup | null, owner: number): Promise<string | null> {
  try {
    const entry = await lookup?.entryOf(owner);

    return entry === undefined || entry === null ? "" : attemptFolder(entry.attempt);
  } catch (error) {
    if (error instanceof PagesSpent) return null;

    throw error;
  }
}

export async function fileWindow(
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  rows: ReadonlyArray<Readonly<Named>>,
): Promise<FileWindow | null> {
  if (rows.length === 0) return null;

  const { directory } = release;
  const lookup = replacedLookup(source, release);
  const entries = new Map(directory.entries.map((entry) => [entry.name, entry]));
  const stored: Array<StoredFile> = [];
  const missing: Array<Named> = [];
  let last: Named | null = null;
  let extent: ReadExtent | null = null;
  let repair = 1;

  for (const row of rows) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the files are taken in order, and a row whose page lookup passes the unit's page limit ends the window before it.
    const folder = await folderOf(lookup, row.owner);

    if (folder === null) break;

    const entry = restorable(directory, entries, row, folder);

    if (entry === null) {
      const bytes = repairBytes(row);

      if (missing.length > 0 && repair + bytes > RESTORE_BIND_BYTES) break;

      missing.push(row);
      repair += bytes;
    } else {
      const next = extentWith(extent, entry);

      if (stored.length > 0 && next.to - next.from > RESTORE_FILE_BYTES) break;

      stored.push({ entry, key: row.key });
      extent = next;
    }

    last = row;
  }

  return last === null ? null : { stored, missing, last };
}
