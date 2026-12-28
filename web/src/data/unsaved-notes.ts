import { heldDraft, heldDraftKeys } from "../base/draft-memory.ts";
import { local, storedKeys, tab } from "../base/storage-change.ts";
import type { StorageOf } from "../base/storage-change.ts";

export const NOTE_DRAFTS = "threadsift.note-draft.";

const LOCK_PREFIX = "threadsift.unsaved.";

export type UnsavedNotes = number | "unknown";

const holding = new Map<string, () => void>();
const unlocked = new Set<string>();

function hold(key: string): void {
  const { promise, resolve } = Promise.withResolvers<void>();

  holding.set(key, resolve);
  unlocked.delete(key);
  navigator.locks
    .request(LOCK_PREFIX + key, { mode: "shared" }, () => promise)
    .catch(() => {
      holding.delete(key);
      unlocked.add(key);
    });
}

function noteKeysIn(storageOf: StorageOf): ReadonlyArray<string> | null {
  return storedKeys(storageOf)?.filter((key) => key.startsWith(NOTE_DRAFTS)) ?? null;
}

function keysInMemory(): ReadonlyArray<string> {
  return heldDraftKeys().filter(
    (key) => key.startsWith(NOTE_DRAFTS) && (heldDraft(key)?.text ?? null) !== null,
  );
}

function draftKeysHere(): ReadonlySet<string> | null {
  const stored = noteKeysIn(tab);

  return stored === null ? null : new Set([...stored, ...keysInMemory()]);
}

function releaseAbsent(present: ReadonlySet<string>): void {
  for (const [key, release] of holding) {
    if (present.has(key)) continue;

    release();
    holding.delete(key);
  }

  for (const key of unlocked) {
    if (!present.has(key)) unlocked.delete(key);
  }
}

export function reconcileDrafts(): void {
  if (!("locks" in navigator)) return;

  const present = draftKeysHere();

  if (present !== null) releaseAbsent(present);

  for (const key of present ?? keysInMemory()) {
    if (!holding.has(key)) hold(key);
  }
}

async function lockedKeys(): Promise<ReadonlySet<string> | null> {
  try {
    const { held = [], pending = [] } = await navigator.locks.query();
    const names = [...held, ...pending].flatMap(({ name }) =>
      name?.startsWith(LOCK_PREFIX) === true ? [name.slice(LOCK_PREFIX.length)] : [],
    );

    return new Set(names);
  } catch {
    return null;
  }
}

export async function countUnsavedNotes(): Promise<UnsavedNotes> {
  const locked = await lockedKeys();
  const here = draftKeysHere();
  const shared = noteKeysIn(local);

  if (locked === null || here === null || shared === null) return "unknown";

  if ([...unlocked].some((key) => here.has(key))) return "unknown";

  return new Set([...locked, ...here, ...shared]).size;
}
