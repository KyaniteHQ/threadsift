import {
  isItemFile,
  itemFileOf,
  keyOfFileRoute,
  parseFileKey,
} from "../../../core/contract/file-keys.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";

type ItemFileKind = Parameters<typeof isItemFile>[1];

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
