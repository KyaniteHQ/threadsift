import { FILE_LIST_LIMIT } from "../contract/file-keys.ts";
import { NOTHING } from "../contract/nothing.ts";
import type { FileStore } from "../kernel/file-store.ts";

type Listing = Pick<FileStore, "list">;

type Removal = Pick<FileStore, "list" | "delete">;

async function* pagesOf(
  files: Listing,
  prefix: string,
  cursor: string | null = null,
): AsyncGenerator<ReadonlyArray<string>> {
  const page = await files.list(prefix, cursor, FILE_LIST_LIMIT);

  yield page.keys;

  if (page.cursor !== null) yield* pagesOf(files, prefix, page.cursor);
}

export async function listedKeys(files: Listing, prefix: string): Promise<ReadonlyArray<string>> {
  const pages: Array<ReadonlyArray<string>> = [];

  for await (const keys of pagesOf(files, prefix)) pages.push(keys);

  return pages.flat();
}

export async function deleteMatching(
  files: Removal,
  prefix: string,
  matching: (keys: ReadonlyArray<string>) => Promise<ReadonlyArray<string>>,
  cursor: string | null = null,
): Promise<number> {
  const page = await files.list(prefix, cursor, FILE_LIST_LIMIT);
  const doomed = await matching(page.keys);

  if (doomed.length > 0) await files.delete(doomed);

  return (
    doomed.length +
    (page.cursor === null ? 0 : await deleteMatching(files, prefix, matching, page.cursor))
  );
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
    await files.delete(page.keys);
    await removeUnder(files, prefix, beforeDelete);
  } else if (page.cursor !== null) {
    await removeUnder(files, prefix, beforeDelete, page.cursor);
  }
}
