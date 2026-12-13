import { z } from "zod";

import { ITEM_REQUEST_BYTES } from "../../../core/contract/limits.ts";
import { attemptFileOf } from "../../export/core/export-format.ts";
import { entryKey } from "../../export/core/zip-read.ts";
import type { ZipDirectory } from "../../export/core/zip-read.ts";
import { isRestorableFile, restorableFileOf } from "./restore-file-keys.ts";
import type { Row } from "./restore-lines.ts";

const FileBackedItem = z.object({ id: z.number().int(), post_text_key: z.string() });

function alternatives(directory: Readonly<ZipDirectory>): ReadonlyMap<string, string | null> {
  const keys = new Map<string, string | null>();

  for (const entry of directory.entries) {
    const held = entryKey(directory, entry);
    const winning = attemptFileOf(held);
    const key = winning?.key ?? held;
    const file = restorableFileOf(key);
    const owner = `${held.slice(0, held.length - key.length)}${file?.itemId ?? ""}`;

    if (file?.kind === "post-text" && entry.size <= ITEM_REQUEST_BYTES) {
      keys.set(owner, keys.has(owner) ? null : key);
    }
  }

  return keys;
}

export function postTextRows(
  directory: Readonly<ZipDirectory>,
  rows: ReadonlyArray<Row>,
  prefixes: ReadonlyArray<string>,
): ReadonlyArray<Row> {
  if (!rows.some((row) => row["post_text_key"] !== null)) return rows;
  const exact = new Set<unknown>(directory.entries.map((entry) => entryKey(directory, entry)));
  const named = (row: Readonly<Row>, at: number) =>
    `${prefixes[at] ?? ""}${String(row["post_text_key"])}`;
  if (rows.every((row, at) => row["post_text_key"] === null || exact.has(named(row, at)))) {
    return rows;
  }
  const keys = alternatives(directory);
  return rows.map((row, at) => {
    const item = FileBackedItem.safeParse(row);
    if (!item.success || exact.has(named(row, at))) return row;
    const owner = String(item.data.id);
    const replacement = keys.get(`${prefixes[at] ?? ""}${owner}`) ?? null;
    return isRestorableFile(item.data.post_text_key, "post-text", owner) && replacement !== null
      ? { ...row, post_text_key: replacement, article_words: null }
      : row;
  });
}
