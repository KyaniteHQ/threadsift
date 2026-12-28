import { heldDraft, holdDraft, releaseDraft } from "../base/draft-memory.ts";
import { storedText, tab, unstore } from "../base/storage-change.ts";
import { isEntered, isLeft, storeInLibrary } from "./entered-library.ts";
import { keyOf } from "./library-entries.ts";
import { NOTE_DRAFTS, reconcileDrafts } from "./unsaved-notes.ts";

export function dropDraftText(key: string): void {
  holdDraft(key, { text: null });
}

export function noteKey(database: string, id: number): string {
  return keyOf(NOTE_DRAFTS, database, id);
}

interface DraftText {
  readonly read: boolean;
  readonly held: boolean;
  readonly text: string | null;
}

export function readDraft(database: string, id: number): DraftText {
  const key = noteKey(database, id);
  const inMemory = heldDraft(key);

  if (inMemory !== null) return { read: true, held: inMemory.text !== null, text: inMemory.text };

  const text = storedText(tab, key);

  return text === undefined || !isEntered(database)
    ? { read: false, held: false, text: null }
    : { read: true, held: false, text };
}

export type DraftPlace = "stored" | "held" | "dropped";

export function changeDraft(database: string, id: number, text: string | null): DraftPlace {
  const key = noteKey(database, id);

  if (isLeft(database)) return "dropped";

  const changed =
    text === null
      ? isEntered(database) && unstore(tab, key)
      : storeInLibrary(tab, database, key, text);

  if (changed) releaseDraft(key);
  else holdDraft(key, { text });

  reconcileDrafts();

  return changed || text === null ? "stored" : "held";
}

export function dropHeldText(database: string, id: number): void {
  const key = noteKey(database, id);

  if (heldDraft(key)?.text !== null) releaseDraft(key);

  reconcileDrafts();
}

export function forgetDraft(database: string, id: number): void {
  changeDraft(database, id, null);
}
