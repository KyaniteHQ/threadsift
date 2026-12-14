import { z } from "zod";

import {
  isRestorableFile,
  isStorableFile,
  restorableFileOf,
} from "../../../core/contract/file-references.ts";
import { ITEM_REQUEST_BYTES } from "../../../core/contract/limits.ts";
import { attemptFileOf } from "../../export/core/export-format.ts";
import { entryKey } from "../../export/core/zip-read.ts";
import type { ZipDirectory, ZipEntry } from "../../export/core/zip-read.ts";
import type { Row } from "./restore-lines.ts";

const FileBackedItem = z.object({ id: z.number().int(), post_text_key: z.string() });

interface TextCandidate {
  readonly owner: string;
  readonly key: string;
  readonly storable: boolean;
}

export function textCandidate(
  directory: Readonly<ZipDirectory>,
  entry: Readonly<ZipEntry>,
): TextCandidate | null {
  const held = entryKey(directory, entry);
  const key = attemptFileOf(held)?.key ?? held;
  const file = restorableFileOf(key);

  if (file?.kind !== "post-text" || entry.size > ITEM_REQUEST_BYTES) return null;

  return {
    owner: `${held.slice(0, held.length - key.length)}${file.itemId}`,
    key,
    storable: isStorableFile(key, "post-text", file.itemId),
  };
}

function alternatives(
  directory: Readonly<ZipDirectory>,
  storableOnly: boolean,
): ReadonlyMap<string, string | null> {
  const keys = new Map<string, string | null>();

  for (const entry of directory.entries) {
    const found = textCandidate(directory, entry);

    if (found !== null && (found.storable || !storableOnly)) {
      keys.set(found.owner, keys.has(found.owner) ? null : found.key);
    }
  }

  return keys;
}

export function postTextRows(
  directory: Readonly<ZipDirectory>,
  rows: ReadonlyArray<Row>,
  prefixes: ReadonlyArray<string>,
  storableOnly: boolean,
): ReadonlyArray<Row> {
  if (!rows.some((row) => row["post_text_key"] !== null)) return rows;
  const exact = new Set<unknown>(directory.entries.map((entry) => entryKey(directory, entry)));
  const named = (row: Readonly<Row>, at: number) =>
    `${prefixes[at] ?? ""}${String(row["post_text_key"])}`;
  if (rows.every((row, at) => row["post_text_key"] === null || exact.has(named(row, at)))) {
    return rows;
  }
  const keys = alternatives(directory, storableOnly);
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
