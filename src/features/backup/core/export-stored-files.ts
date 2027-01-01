import type { StoredFiles } from "../../../core/contract/export-contract.ts";
import { itemFileOf } from "../../../core/contract/file-keys.ts";
import { restoreTakes } from "../../../core/contract/file-references.ts";
import { shownItemIds } from "./export-refused-records.ts";
import type { ZipFile } from "./zip.ts";

const FEWEST_LOST_FILES = 2;

export function storedFilesOf(
  itemId: number,
  { files, gone }: Readonly<{ files: ReadonlyArray<ZipFile>; gone: number }>,
): StoredFiles {
  const kept = files.flatMap(({ name, bytes }) => {
    const kind = itemFileOf(name)?.kind;

    return kind === undefined ? [] : [restoreTakes(kind, bytes.length)];
  });
  const tooLarge = kept.filter((taken) => !taken).length;

  return {
    read: kept.length,
    gone,
    tooLarge,
    itemIds: gone + tooLarge === 0 ? [] : [itemId],
  };
}

export function withStoredFiles(before: StoredFiles, more: StoredFiles): StoredFiles {
  return {
    read: before.read + more.read,
    gone: before.gone + more.gone,
    tooLarge: before.tooLarge + more.tooLarge,
    itemIds: shownItemIds(before.itemIds, more.itemIds),
  };
}

class ExportStoreEmpty extends Error {}

export function refuseEmptyStore({ read, gone }: StoredFiles): void {
  if (read === 0 && gone >= FEWEST_LOST_FILES) {
    throw new ExportStoreEmpty(`The file store holds none of the ${String(gone)} files asked for`);
  }
}
