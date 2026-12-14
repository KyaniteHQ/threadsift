import { z } from "zod";

import { isItemFile, itemFileOf, keyOfFileRoute, parseFileKey } from "./file-keys.ts";
import { RESTORE_ID_LIMIT } from "./restore-contract.ts";

type ItemFileKind = Parameters<typeof isItemFile>[1];

const FILE_REFERENCES = {
  items: { key: "post_text_key", owner: "id", kind: "post-text" },
  media: { key: "file_key", owner: "item_id", kind: "image" },
} as const;

export function restorableFileOf(key: string) {
  return itemFileOf(key, RESTORE_ID_LIMIT);
}

export function isRestorableFile(key: string, kind: ItemFileKind, itemId: string): boolean {
  return isItemFile(key, kind, itemId, RESTORE_ID_LIMIT);
}

export function isStorableFile(key: string, kind: ItemFileKind, itemId: string): boolean {
  return isRestorableFile(key, kind, itemId) && parseFileKey(key) !== null;
}

export function isRestorableImageRoute(path: string, itemId: number): boolean {
  const key = keyOfFileRoute(path);

  return key !== null && isRestorableFile(key, "image", String(itemId));
}

export function fileReferenceOf(table: string) {
  return table === "items" || table === "media" ? FILE_REFERENCES[table] : null;
}

export function holdsFileReference(
  { kind }: Readonly<{ kind: ItemFileKind }>,
  { key, owner }: Readonly<{ key: unknown; owner: unknown }>,
  storable: boolean,
): boolean {
  const parsed = z.string().nullable().safeParse(key);

  if (!parsed.success) return false;
  if (parsed.data === null) return true;

  const valid = storable ? isStorableFile : isRestorableFile;

  return valid(parsed.data, kind, String(owner));
}
