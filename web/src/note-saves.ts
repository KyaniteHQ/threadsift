import { noteKey } from "./database-storage.ts";
import { putNote } from "./keeping-api.ts";
import type { NoteSaveResult } from "./keeping-api.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft } from "./note-draft.ts";
import type { OpenSave } from "./note-state.ts";
import { keptSaves } from "./save-memory.ts";
import type { NoteAnswer } from "./save-memory.ts";

async function settled(
  database: string,
  itemId: number,
  sent: Readonly<NoteDraft>,
): Promise<NoteSaveResult | null> {
  const key = noteKey(database, itemId);
  const lost = keptSaves.get(key)?.sent;
  const answer = await putNote(itemId, sent, database).catch(() => null);

  if (keptSaves.get(key)?.sent !== sent) return answer;

  if (answer === null) keptSaves.set(key, { sent, answer: null });
  else if (answer.kind === "restoring" && lost !== undefined) {
    keptSaves.set(key, { sent: lost, answer: null });
  } else keptSaves.delete(key);

  if (answer?.kind === "saved" && recoverDraft(database, itemId).draft?.body === sent.body) {
    keepDraft(database, itemId, null, null);
  }

  return answer;
}

export function sendNote(database: string, itemId: number, sent: Readonly<NoteDraft>): NoteAnswer {
  const answer = settled(database, itemId, sent);

  keptSaves.set(noteKey(database, itemId), { sent, answer });

  return answer;
}

interface FollowedSave extends OpenSave {
  readonly answer: NoteAnswer | null;
}

export function openSave(database: string, itemId: number): FollowedSave | null {
  const kept = keptSaves.get(noteKey(database, itemId));

  return kept === undefined
    ? null
    : { ...kept.sent, running: kept.answer !== null, answer: kept.answer };
}

export function forgetUnanswered(database: string, itemId: number): void {
  if (openSave(database, itemId)?.running === false) keptSaves.delete(noteKey(database, itemId));
}
