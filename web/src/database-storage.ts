import { z } from "zod";

import { changeStorage } from "./storage-change.ts";

export const NOTE_DRAFTS = "threadsift.note-draft.";

export const RESTORE_FINGERPRINTS = "threadsift.restore.";

export const MODEL_LAYOUTS = "threadsift.model-layouts.";

type StoragePrefix = typeof NOTE_DRAFTS | typeof RESTORE_FINGERPRINTS | typeof MODEL_LAYOUTS;

const PREFIXES: ReadonlyArray<StoragePrefix> = [NOTE_DRAFTS, RESTORE_FINGERPRINTS, MODEL_LAYOUTS];

const ENTERED = "threadsift.database";

const EnteredSchema = z
  .object({ database: z.string().min(1).nullable(), askedAt: z.number() })
  .transform(({ database, askedAt }) => ({ database, enteredAt: askedAt }));

const WHOLE_ID = /^\d+$/u;

function databaseOfKey(key: string): string | null | undefined {
  const prefix = PREFIXES.find((each) => key.startsWith(each));

  if (prefix === undefined) return undefined;

  const parts = key.slice(prefix.length).split(".");
  const [database, id] = parts.length === 1 ? [null, parts[0]] : parts;

  if (parts.length > 2 || database === "" || id === undefined || !WHOLE_ID.test(id)) {
    return undefined;
  }

  return database ?? null;
}

type StorageOf = () => Storage;

const local: StorageOf = () => localStorage;

const tab: StorageOf = () => sessionStorage;

function removeKeysWhere(storageOf: StorageOf, removes: (key: string) => boolean): void {
  changeStorage(() => {
    const storage = storageOf();

    for (const key of Object.keys(storage)) {
      if (removes(key)) storage.removeItem(key);
    }
  });
}

function removeEntriesWhere(removes: (key: string) => boolean): void {
  removeKeysWhere(local, removes);
  removeKeysWhere(tab, removes);
}

type Entered = z.output<typeof EnteredSchema>;

export interface Observation {
  readonly database: string;
  readonly startedAt: number;
  readonly arrivedAt: number;
}

function enteredBefore(): Entered | null {
  try {
    return EnteredSchema.parse(JSON.parse(localStorage.getItem(ENTERED) ?? "null"));
  } catch {
    return null;
  }
}

function laterThan(entered: Readonly<Entered> | null, observed: Readonly<Observation>): boolean {
  return (
    entered === null ||
    entered.database === observed.database ||
    observed.startedAt > entered.enteredAt
  );
}

async function acrossTabs<Result>(step: () => Result): Promise<Result> {
  if (!("locks" in navigator)) return step();

  try {
    return await navigator.locks.request(ENTERED, step);
  } catch {
    return step();
  }
}

function markEntered(database: string | null, enteredAt: number): boolean {
  return changeStorage(() => {
    localStorage.setItem(ENTERED, JSON.stringify({ database, askedAt: enteredAt }));
  });
}

function entering({ database, arrivedAt }: Readonly<Observation>): void {
  const written = markEntered(database, arrivedAt);

  if (written) {
    removeEntriesWhere((key) => {
      const owner = databaseOfKey(key);

      return owner !== undefined && owner !== database;
    });
  }
}

export function enterDatabase(
  observed: Readonly<Observation>,
  publish: () => boolean,
): Promise<boolean> {
  return acrossTabs(() => {
    const entered = enteredBefore();

    if (!laterThan(entered, observed) || !publish()) return false;

    if (entered?.database !== observed.database) entering(observed);

    return true;
  });
}

export function whenLater(
  observed: Readonly<Observation>,
  publish: () => boolean,
): Promise<boolean> {
  return acrossTabs(() => laterThan(enteredBefore(), observed) && publish());
}

function forget(): void {
  markEntered(null, Date.now());
  removeEntriesWhere((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
}

export function forgetLibraryEntries(): Promise<void> {
  return acrossTabs(forget);
}

export function forgetTabDraftsOfOtherLibraries(): void {
  const entered = enteredBefore();

  if (entered === null) return;

  removeKeysWhere(tab, (key) => {
    const owner = databaseOfKey(key);

    return key.startsWith(NOTE_DRAFTS) && owner !== undefined && owner !== entered.database;
  });
}

function keyOf(prefix: StoragePrefix, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

function isEntered(database: string): boolean {
  return enteredBefore()?.database === database;
}

function store(storageOf: StorageOf, database: string, key: string, text: string): boolean {
  return (
    isEntered(database) &&
    changeStorage(() => {
      storageOf().setItem(key, text);
    })
  );
}

function unstore(storageOf: StorageOf, key: string): boolean {
  return changeStorage(() => {
    storageOf().removeItem(key);
  });
}

export function readEntry(prefix: StoragePrefix, database: string, id: number): string | null {
  try {
    return localStorage.getItem(keyOf(prefix, database, id));
  } catch {
    return null;
  }
}

export function writeEntry(prefix: StoragePrefix, database: string, id: number, text: string) {
  return store(local, database, keyOf(prefix, database, id), text);
}

export function removeEntry(prefix: StoragePrefix, database: string, id: number): boolean {
  return unstore(local, keyOf(prefix, database, id));
}

export function readOldDraft(database: string, id: number): string | null {
  try {
    return isEntered(database) ? localStorage.getItem(keyOf(NOTE_DRAFTS, database, id)) : null;
  } catch {
    return null;
  }
}

export function removeOldDraft(database: string, id: number, holding?: string): boolean {
  const key = keyOf(NOTE_DRAFTS, database, id);

  return (
    isEntered(database) &&
    changeStorage(() => {
      if (holding === undefined || localStorage.getItem(key) === holding) {
        localStorage.removeItem(key);
      }
    })
  );
}

export function readTabDraft(database: string, id: number): string | null {
  try {
    return isEntered(database) ? sessionStorage.getItem(keyOf(NOTE_DRAFTS, database, id)) : null;
  } catch {
    return null;
  }
}

export function writeTabDraft(database: string, id: number, text: string): boolean {
  return store(tab, database, keyOf(NOTE_DRAFTS, database, id), text);
}

export function removeTabDraft(database: string, id: number): boolean {
  return isEntered(database) && unstore(tab, keyOf(NOTE_DRAFTS, database, id));
}
