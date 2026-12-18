import { parseFileKey } from "../../../core/contract/file-keys.ts";
import { ITEM_FILE_BYTES, restorableFileOf } from "../../../core/contract/file-references.ts";
import { RESTORE_BIND_BYTES, RESTORE_FILE_BYTES } from "../../../core/contract/restore-contract.ts";
import { storedFileOf } from "../../export/core/export-format.ts";
import { entryKey, extentWith } from "../../export/core/zip-read.ts";
import type { ReadExtent, ZipDirectory, ZipEntry } from "../../export/core/zip-read.ts";
import { repairBytes } from "./named-files.ts";
import type { Named } from "./named-files.ts";

export interface StoredFile {
  readonly entry: ZipEntry;
  readonly key: string;
}

export interface FileWindow {
  readonly stored: ReadonlyArray<StoredFile>;
  readonly missing: ReadonlyArray<Named>;
  readonly last: Named;
}

type Entries = ReadonlyMap<string, Readonly<ZipEntry>>;

function lastWritten(directory: Readonly<ZipDirectory>): Entries {
  const held = new Map<string, { readonly entry: ZipEntry; readonly pass: number }>();

  for (const entry of directory.entries) {
    const { key, pass } = storedFileOf(entryKey(directory, entry));

    if ((held.get(key)?.pass ?? -1) < pass) held.set(key, { entry, pass });
  }

  return new Map(Array.from(held, ([key, { entry }]) => [key, entry]));
}

function restorable(entries: Readonly<Entries>, { owner, key }: Readonly<Named>): ZipEntry | null {
  const entry = entries.get(key);
  const file = restorableFileOf(key);

  if (entry === undefined || file === null || file.itemId !== String(owner)) return null;

  return parseFileKey(key) === null || entry.size > ITEM_FILE_BYTES[file.kind] ? null : entry;
}

export function fileWindow(
  directory: Readonly<ZipDirectory>,
  rows: ReadonlyArray<Readonly<Named>>,
): FileWindow | null {
  const entries = lastWritten(directory);
  const stored: Array<StoredFile> = [];
  const missing: Array<Named> = [];
  let last: Named | null = null;
  let extent: ReadExtent | null = null;
  let repair = 1;

  for (const row of rows) {
    const entry = restorable(entries, row);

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
