import { local, readStorage, storeForBrowser, storedText } from "../base/storage-change.ts";
import { enteredBefore } from "./entered-library.ts";

const RESTORE = "threadsift.restore.";

const LINKS = "threadsift.links.";

const WHOLE_ID = /^\d+$/u;

const prefixOf = (key: string): string | undefined =>
  [RESTORE, LINKS].find((prefix) => key.startsWith(prefix));

export function isLibraryEntry(key: string): boolean {
  return prefixOf(key) !== undefined;
}

export function databaseOfKey(key: string): string | undefined {
  const prefix = prefixOf(key);

  if (prefix === undefined) return undefined;

  const [database, id, ...rest] = key.slice(prefix.length).split(".");

  return database === "" || id === undefined || !WHOLE_ID.test(id) || rest.length > 0
    ? undefined
    : database;
}

function keyOf(prefix: string, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

function write(database: string, key: string, text: string): boolean {
  return enteredBefore()?.database === database && storeForBrowser(local, key, text);
}

export function readFingerprint(database: string, id: number) {
  return storedText(local, keyOf(RESTORE, database, id));
}

export function writeFingerprint(database: string, id: number, text: string) {
  return write(database, keyOf(RESTORE, database, id), text);
}

export function linkRunKey(database: string, id: number): string {
  return keyOf(LINKS, database, id);
}

export function linkRunKeys(database: string): ReadonlyArray<string> {
  const keys = readStorage(() => Object.keys(localStorage), null) ?? [];

  return keys.filter((key) => key.startsWith(LINKS) && databaseOfKey(key) === database);
}

export function writeLinkRun(database: string, key: string, text: string): boolean {
  return write(database, key, text);
}
