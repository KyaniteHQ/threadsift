import { REFUSED_ITEMS_SHOWN } from "../../../core/contract/export-contract.ts";
import type { StoredFiles } from "../../../core/contract/export-contract.ts";
import { itemFileOf } from "../../../core/contract/file-keys.ts";
import { ITEM_FILE_BYTES } from "../../../core/contract/file-references.ts";
import type { ZipFile } from "./zip.ts";

const FEWEST_LOST_FILES = 2;

export function storedFilesOf(
  itemId: number,
  { files, gone }: Readonly<{ files: ReadonlyArray<ZipFile>; gone: number }>,
): StoredFiles {
  const kept = files.flatMap(({ name, bytes }) => {
    const kind = itemFileOf(name)?.kind;

    return kind === undefined ? [] : [bytes.length > ITEM_FILE_BYTES[kind]];
  });
  const tooLarge = kept.filter(Boolean).length;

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
    itemIds: [...new Set([...before.itemIds, ...more.itemIds])].slice(0, REFUSED_ITEMS_SHOWN),
  };
}

class ExportStoreEmpty extends Error {}

export function refuseEmptyStore({ read, gone }: StoredFiles): void {
  if (read === 0 && gone >= FEWEST_LOST_FILES) {
    throw new ExportStoreEmpty(`The file store holds none of the ${String(gone)} files asked for`);
  }
}
