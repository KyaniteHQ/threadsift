import { z } from "zod";

import { ITEM_REQUEST_BYTES } from "../../../core/contract/limits.ts";
import { entryKey } from "../../export/core/zip-read.ts";
import type { ZipDirectory } from "../../export/core/zip-read.ts";
import { isRestorableFile, restorableFileOf } from "./restore-file-keys.ts";
import type { Row } from "./restore-lines.ts";

const FileBackedItem = z.object({ id: z.number().int(), post_text_key: z.string() });

export function postTextRows(
  directory: Readonly<ZipDirectory>,
  rows: ReadonlyArray<Row>,
): ReadonlyArray<Row> {
  if (!rows.some((row) => row["post_text_key"] !== null)) return rows;
  const exact = new Set<unknown>(directory.entries.map((entry) => entryKey(directory, entry)));
  if (rows.every((row) => row["post_text_key"] === null || exact.has(row["post_text_key"]))) {
    return rows;
  }
  const keys = new Map<string, string | null>();
  for (const entry of directory.entries) {
    const key = entryKey(directory, entry);
    const file = restorableFileOf(key);
    if (file?.kind !== "post-text") continue;
    if (entry.size <= ITEM_REQUEST_BYTES) keys.set(file.itemId, keys.has(file.itemId) ? null : key);
  }
  return rows.map((row) => {
    const item = FileBackedItem.safeParse(row);
    if (!item.success || exact.has(item.data.post_text_key)) return row;
    const owner = String(item.data.id);
    const replacement = keys.get(owner) ?? null;
    return isRestorableFile(item.data.post_text_key, "post-text", owner) && replacement !== null
      ? { ...row, post_text_key: replacement, article_words: null }
      : row;
  });
}
