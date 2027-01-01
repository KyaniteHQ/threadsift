import { z } from "zod";

import { isItemFile, itemFileOf } from "./file-keys.ts";
import { IMAGE_MAX_BYTES, ITEM_REQUEST_BYTES } from "./limits.ts";
import { RESTORE_ID_LIMIT } from "./restore-contract.ts";

export type ItemFileKind = Parameters<typeof isItemFile>[1];

const FILE_REFERENCES = {
  items: { key: "post_text_key", owner: "id", kind: "post-text" },
  media: { key: "file_key", owner: "item_id", kind: "image" },
} as const;

const ITEM_FILE_BYTES = {
  image: IMAGE_MAX_BYTES,
  "post-text": ITEM_REQUEST_BYTES,
} as const satisfies Readonly<Record<ItemFileKind, number>>;

export function restoreTakes(kind: ItemFileKind, bytes: number): boolean {
  return bytes <= ITEM_FILE_BYTES[kind];
}

export function restorableFileOf(key: string) {
  return itemFileOf(key, RESTORE_ID_LIMIT);
}

export function isRestorableFile(key: string, kind: ItemFileKind, itemId: string): boolean {
  return isItemFile(key, kind, itemId, RESTORE_ID_LIMIT);
}

export function fileReferenceOf(table: string) {
  return table === "items" || table === "media" ? FILE_REFERENCES[table] : null;
}

export function holdsFileReference(
  { kind }: Readonly<{ kind: ItemFileKind }>,
  { key, owner }: Readonly<{ key: unknown; owner: unknown }>,
): boolean {
  const parsed = z.string().nullable().safeParse(key);

  if (!parsed.success) return false;
  return parsed.data === null || isRestorableFile(parsed.data, kind, String(owner));
}
