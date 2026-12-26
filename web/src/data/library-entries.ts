import { local, readStorage } from "../base/storage-change.ts";
import { storeInLibrary } from "./entered-library.ts";
import { NOTE_DRAFTS } from "./unsaved-notes.ts";

export const RESTORE_FINGERPRINTS = "threadsift.restore.";

export const MODEL_LAYOUTS = "threadsift.model-layouts.";

export const READING_ITEM = "threadsift.reading.";

export const READING_PLACES = "threadsift:reading-places";

export const PREFIXES = [NOTE_DRAFTS, RESTORE_FINGERPRINTS, MODEL_LAYOUTS, READING_ITEM] as const;

export type StoragePrefix = (typeof PREFIXES)[number];

const WHOLE_ID = /^\d+$/u;

export function databaseOfKey(key: string): string | null | undefined {
  const prefix = PREFIXES.find((each) => key.startsWith(each));

  if (prefix === undefined) return undefined;

  const parts = key.slice(prefix.length).split(".");
  const [database, id] = parts.length === 1 ? [null, parts[0]] : parts;

  if (parts.length > 2 || database === "" || id === undefined || !WHOLE_ID.test(id)) {
    return undefined;
  }

  return database ?? null;
}

export function keyOf(prefix: StoragePrefix, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

export function readEntry(prefix: StoragePrefix, database: string, id: number): string | null {
  return readStorage(() => localStorage.getItem(keyOf(prefix, database, id)), null);
}

export function writeEntry(prefix: StoragePrefix, database: string, id: number, text: string) {
  return storeInLibrary(local, database, keyOf(prefix, database, id), text);
}
