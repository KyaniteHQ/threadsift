import { FILE_LIST_LIMIT } from "../contract/file-keys.ts";
import { NOTHING } from "../contract/nothing.ts";
import type { FilePage, FileStore } from "../kernel/file-store.ts";

type Listing = Pick<FileStore, "list">;

type Removal = Pick<FileStore, "list" | "delete">;

export async function listedKeys(files: Listing, prefix: string): Promise<ReadonlyArray<string>> {
  const pages: Array<ReadonlyArray<string>> = [];
  let cursor: string | null = null;

  do {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each page starts at the cursor of the one before it.
    const page: FilePage = await files.list(prefix, cursor, FILE_LIST_LIMIT);

    pages.push(page.keys);
    cursor = page.cursor;
  } while (cursor !== null);

  return pages.flat();
}

export async function deleteMatching(
  files: Removal,
  prefix: string,
  matching: (keys: ReadonlyArray<string>) => Promise<ReadonlyArray<string>>,
): Promise<number> {
  let deleted = 0;
  let cursor: string | null = null;

  do {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each page starts at the cursor of the one before it.
    const page: FilePage = await files.list(prefix, cursor, FILE_LIST_LIMIT);
    // oxlint-disable-next-line eslint/no-await-in-loop -- the keys of one page are checked and deleted before the next is listed.
    const doomed = page.keys.length === 0 ? [] : await matching(page.keys);

    // oxlint-disable-next-line eslint/no-await-in-loop -- the keys of one page are checked and deleted before the next is listed.
    if (doomed.length > 0) await files.delete(doomed);

    deleted += doomed.length;
    cursor = page.cursor;
  } while (cursor !== null);

  return deleted;
}

export async function removeUnder(
  files: Removal,
  prefix: string,
  beforeDelete: () => Promise<void> | void = NOTHING,
  cursor: string | null = null,
): Promise<void> {
  const page = await files.list(prefix, cursor, FILE_LIST_LIMIT);

  if (page.keys.length > 0) {
    await beforeDelete();
    // oxlint-disable-next-line threadsift/listed-file-deletes -- every caller gives the folder of one Export that has ended, and autoincrement gives its id to no other Export.
    await files.delete(page.keys);
    await removeUnder(files, prefix, beforeDelete);
  } else if (page.cursor !== null) {
    await removeUnder(files, prefix, beforeDelete, page.cursor);
  }
}
