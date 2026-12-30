import { local, storeForBrowser, storedText } from "../base/storage-change.ts";
import { enteredBefore } from "./entered-library.ts";

const PREFIX = "threadsift.restore.";

const WHOLE_ID = /^\d+$/u;

export function isLibraryEntry(key: string): boolean {
  return key.startsWith(PREFIX);
}

export function databaseOfKey(key: string): string | undefined {
  if (!isLibraryEntry(key)) return undefined;

  const [database, id, ...rest] = key.slice(PREFIX.length).split(".");

  return database === "" || id === undefined || !WHOLE_ID.test(id) || rest.length > 0
    ? undefined
    : database;
}

function keyOf(database: string, id: number): string {
  return `${PREFIX}${database}.${String(id)}`;
}

export function readFingerprint(database: string, id: number) {
  return storedText(local, keyOf(database, id));
}

export function writeFingerprint(database: string, id: number, text: string) {
  return (
    enteredBefore()?.database === database && storeForBrowser(local, keyOf(database, id), text)
  );
}
