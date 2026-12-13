import { z } from "zod";

import { changeStorage } from "./storage-change.ts";

export const NOTE_DRAFTS = "threadsift.note-draft.";

export const RESTORE_FINGERPRINTS = "threadsift.restore.";

export const MODEL_LAYOUTS = "threadsift.model-layouts.";

type StoragePrefix = typeof NOTE_DRAFTS | typeof RESTORE_FINGERPRINTS | typeof MODEL_LAYOUTS;

const PREFIXES: ReadonlyArray<StoragePrefix> = [NOTE_DRAFTS, RESTORE_FINGERPRINTS, MODEL_LAYOUTS];

const ENTERED = "threadsift.database";

const SIGNED_OUT = "threadsift.signed-out";

const EnteredSchema = z.object({ database: z.string().min(1).nullable(), askedAt: z.number() });

const SessionDraftSchema = z.object({ signedOut: z.string().nullable(), text: z.string() });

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

function removeKeysWhere(storage: Readonly<Storage>, removes: (key: string) => boolean): void {
  for (const key of Object.keys(storage)) {
    if (removes(key)) storage.removeItem(key);
  }
}

function removeEntriesWhere(removes: (key: string) => boolean): void {
  removeKeysWhere(localStorage, removes);
  removeKeysWhere(sessionStorage, removes);
}

function enteredBefore(): z.infer<typeof EnteredSchema> | null {
  try {
    return EnteredSchema.parse(JSON.parse(localStorage.getItem(ENTERED) ?? "null"));
  } catch {
    return null;
  }
}

export function enterDatabase(database: string, askedAt: number): void {
  changeStorage(() => {
    const entered = enteredBefore();

    if (entered !== null && entered.database !== database && entered.askedAt >= askedAt) return;

    localStorage.setItem(
      ENTERED,
      JSON.stringify({ database, askedAt: Math.max(askedAt, entered?.askedAt ?? askedAt) }),
    );

    removeEntriesWhere((key) => {
      const owner = databaseOfKey(key);

      return owner !== undefined && owner !== database;
    });
  });
}

export function forgetLibraryEntries(): void {
  changeStorage(() => {
    localStorage.setItem(ENTERED, JSON.stringify({ database: null, askedAt: Date.now() }));
    localStorage.setItem(SIGNED_OUT, crypto.getRandomValues(new Uint32Array(2)).join("-"));
    removeEntriesWhere((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  });
}

function keyOf(prefix: StoragePrefix, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

function store(storage: Readonly<Storage>, database: string, key: string, text: string): boolean {
  return (
    enteredBefore()?.database === database &&
    changeStorage(() => {
      storage.setItem(key, text);
    })
  );
}

function unstore(storage: Readonly<Storage>, key: string): boolean {
  return changeStorage(() => {
    storage.removeItem(key);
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
  return store(localStorage, database, keyOf(prefix, database, id), text);
}

export function removeEntry(prefix: StoragePrefix, database: string, id: number): boolean {
  return unstore(localStorage, keyOf(prefix, database, id));
}

function signedOutMark(): string | null {
  try {
    return localStorage.getItem(SIGNED_OUT);
  } catch {
    return null;
  }
}

export function readTabDraft(database: string, id: number): string | null {
  try {
    const kept = SessionDraftSchema.parse(
      JSON.parse(sessionStorage.getItem(keyOf(NOTE_DRAFTS, database, id)) ?? "null"),
    );

    return kept.signedOut === signedOutMark() ? kept.text : null;
  } catch {
    return null;
  }
}

export function writeTabDraft(database: string, id: number, text: string): boolean {
  const kept = JSON.stringify({ signedOut: signedOutMark(), text });

  return store(sessionStorage, database, keyOf(NOTE_DRAFTS, database, id), kept);
}

export function removeTabDraft(database: string, id: number): boolean {
  return unstore(sessionStorage, keyOf(NOTE_DRAFTS, database, id));
}
