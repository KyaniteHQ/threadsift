import { z } from "zod";

import { itemFileOf } from "../../../core/contract/file-keys.ts";
import { ITEM_REQUEST_BYTES } from "../../../core/contract/limits.ts";
import type { ZipDirectory } from "../../export/core/zip-read.ts";
import type { Row } from "./restore-lines.ts";

const FileBackedItem = z.object({ id: z.number().int(), post_text_key: z.string() });

export function postTextRows(
  directory: Readonly<ZipDirectory>,
  rows: readonly Row[],
): readonly Row[] {
  if (!rows.some((row) => row["post_text_key"] !== null)) return rows;
  const keys = new Map<string, string | null>();
  const exact = new Set<string>();
  for (const entry of directory.entries) {
    const key = entry.name.slice(directory.root.length + 1);
    const file = itemFileOf(key);
    if (file?.kind !== "post-text") continue;
    exact.add(key);
    if (entry.size <= ITEM_REQUEST_BYTES) keys.set(file.itemId, keys.has(file.itemId) ? null : key);
  }
  return rows.map((row) => {
    const item = FileBackedItem.safeParse(row);
    if (!item.success || exact.has(item.data.post_text_key)) return row;
    const owner = String(item.data.id);
    const file = itemFileOf(item.data.post_text_key);
    const replacement = keys.get(owner) ?? null;
    return file?.kind === "post-text" && file.itemId === owner && replacement !== null
      ? { ...row, post_text_key: replacement }
      : row;
  });
}
