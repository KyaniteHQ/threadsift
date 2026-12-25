import { heldDraft, holdDraft, releaseDraft } from "../base/draft-memory.ts";
import type { OldCopy } from "../base/draft-memory.ts";
import { changeStorage, readStorage, tab, unstore } from "../base/storage-change.ts";
import { isEntered, isLeft, storeInLibrary } from "./entered-library.ts";
import { keyOf } from "./library-entries.ts";
import { NOTE_DRAFTS, reconcileDrafts } from "./unsaved-notes.ts";

const WHATEVER: OldCopy = { holding: null };

export function dropDraftText(key: string): void {
  holdDraft(key, { text: null, old: WHATEVER });
}

export function noteKey(database: string, id: number): string {
  return keyOf(NOTE_DRAFTS, database, id);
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
  const changed =
    text === null ? removes && unstore(tab, key) : storeInLibrary(tab, database, key, text);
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
