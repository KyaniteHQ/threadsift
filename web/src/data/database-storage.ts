import { z } from "zod";

import { heldDraft, heldDraftKeys, holdDraft, releaseDraft } from "../base/draft-memory.ts";
import type { OldCopy } from "../base/draft-memory.ts";
import {
  changeStorage,
  local,
  readStorage,
  storedKeys,
  tab,
  unstore,
} from "../base/storage-change.ts";
import type { StorageOf } from "../base/storage-change.ts";
import { dropSavesWhere } from "./save-memory.ts";
import { NOTE_DRAFTS, reconcileDrafts } from "./unsaved-notes.ts";

export const RESTORE_FINGERPRINTS = "threadsift.restore.";

export const MODEL_LAYOUTS = "threadsift.model-layouts.";

export const READING_ITEM = "threadsift.reading.";

const PREFIXES = [NOTE_DRAFTS, RESTORE_FINGERPRINTS, MODEL_LAYOUTS, READING_ITEM] as const;

type StoragePrefix = (typeof PREFIXES)[number];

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

const WHATEVER: OldCopy = { holding: null };

function dropText(key: string): void {
  holdDraft(key, { text: null, old: WHATEVER });
}

function removeEntriesWhere(removes: (key: string) => boolean): void {
  const keys = new Set([...storedKeys(local), ...storedKeys(tab), ...heldDraftKeys()]);

  dropSavesWhere(removes);

  for (const key of keys) {
    if (!removes(key)) continue;

    const removed = [local, tab].map((storageOf) => unstore(storageOf, key));

    if (!removed.includes(false)) releaseDraft(key);
    else if (key.startsWith(NOTE_DRAFTS)) dropText(key);
  }

  reconcileDrafts();
}

type Entered = z.output<typeof EnteredSchema>;

export interface Observation {
  readonly database: string;
  readonly startedAt: number;
  readonly arrivedAt: number;
}

function enteredBefore(): Entered | null {
  return readStorage(
    () => EnteredSchema.parse(JSON.parse(localStorage.getItem(ENTERED) ?? "null")),
    null,
  );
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
  const ofAnotherLibrary = (key: string): boolean => {
    const owner = databaseOfKey(key);

    return owner !== undefined && owner !== database;
  };

  if (markEntered(database, arrivedAt)) removeEntriesWhere(ofAnotherLibrary);
  else forgetHeldWhere(ofAnotherLibrary);
}

function forgetHeldWhere(releases: (key: string) => boolean): void {
  dropSavesWhere(releases);

  for (const key of heldDraftKeys()) {
    if (releases(key)) dropText(key);
  }

  reconcileDrafts();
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

export function forgetLibraryEntries(signedOut: () => boolean): Promise<void> {
  return acrossTabs(() => {
    if (signedOut()) forget();
  });
}

export function libraryEnteredSince(startedAt: number): boolean {
  const entered = enteredBefore();

  return entered !== null && entered.database !== null && startedAt <= entered.enteredAt;
}

export function signedOutInAnotherTab(): boolean {
  return enteredBefore()?.database === null;
}

export function forgetTabNotesOfOtherLibraries(): void {
  const entered = enteredBefore();

  if (entered === null) return;

  const ofAnotherLibrary = (key: string): boolean => {
    const owner = databaseOfKey(key);

    return key.startsWith(NOTE_DRAFTS) && owner !== undefined && owner !== entered.database;
  };

  for (const key of storedKeys(tab)) {
    if (ofAnotherLibrary(key) && !unstore(tab, key)) dropText(key);
  }

  forgetHeldWhere(ofAnotherLibrary);
}

function keyOf(prefix: StoragePrefix, database: string, id: number): string {
  return `${prefix}${database}.${String(id)}`;
}

export function noteKey(database: string, id: number): string {
  return keyOf(NOTE_DRAFTS, database, id);
}

function isEntered(database: string): boolean {
  return enteredBefore()?.database === database;
}

export function isLeft(database: string): boolean {
  const entered = enteredBefore();

  return entered !== null && entered.database !== database;
}

function store(storageOf: StorageOf, database: string, key: string, text: string): boolean {
  return (
    isEntered(database) &&
    changeStorage(() => {
      storageOf().setItem(key, text);
    })
  );
}

export function readEntry(prefix: StoragePrefix, database: string, id: number): string | null {
  return readStorage(() => localStorage.getItem(keyOf(prefix, database, id)), null);
}

export function writeEntry(prefix: StoragePrefix, database: string, id: number, text: string) {
  return store(local, database, keyOf(prefix, database, id), text);
}

export interface DraftCopy {
  readonly text: string;
  readonly old: OldCopy | null;
}

interface DraftCopies {
  readonly read: boolean;
  readonly held: boolean;
  readonly copies: ReadonlyArray<DraftCopy>;
}

export function readDrafts(database: string, id: number): DraftCopies {
  const key = noteKey(database, id);
  const inMemory = heldDraft(key);

  if (inMemory !== null) {
    const { text, old } = inMemory;

    return { read: true, held: text !== null, copies: text === null ? [] : [{ text, old }] };
  }

  const stored = readStorage(
    () => ({ own: sessionStorage.getItem(key), old: localStorage.getItem(key) }),
    null,
  );

  if (stored === null || !isEntered(database)) return { read: false, held: false, copies: [] };

  const { own, old } = stored;

  return {
    read: true,
    held: false,
    copies: [
      ...(own === null ? [] : [{ text: own, old: null }]),
      ...(old === null ? [] : [{ text: old, old: { holding: old } }]),
    ],
  };
}

function removeOld(key: string, { holding }: OldCopy): boolean {
  return changeStorage(() => {
    if (holding === null || localStorage.getItem(key) === holding) localStorage.removeItem(key);
  });
}

export type DraftPlace = "stored" | "held" | "dropped";

export function changeDraft(
  database: string,
  id: number,
  text: string | null,
  replaces: OldCopy | null,
): DraftPlace {
  const key = noteKey(database, id);

  if (isLeft(database)) return "dropped";

  const old = replaces ?? heldDraft(key)?.old ?? null;
  const removes = text === null && isEntered(database);
  const changed = text === null ? removes && unstore(tab, key) : store(tab, database, key, text);
  const oldGone = old === null || ((changed || removes) && removeOld(key, old));

  if (changed && oldGone) releaseDraft(key);
  else holdDraft(key, { text, old: oldGone ? null : old });

  reconcileDrafts();

  return changed || text === null ? "stored" : "held";
}

export function dropHeldText(database: string, id: number): void {
  const key = noteKey(database, id);

  if (heldDraft(key)?.text !== null) releaseDraft(key);

  reconcileDrafts();
}

export function forgetDrafts(database: string, id: number): void {
  changeDraft(database, id, null, WHATEVER);
}
