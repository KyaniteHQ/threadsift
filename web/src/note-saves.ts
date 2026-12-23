import { isLeft, noteKey } from "./database-storage.ts";
import { putNote } from "./keeping-api.ts";
import type { NoteSaveResult } from "./keeping-api.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft } from "./note-draft.ts";
import type { OpenSave } from "./note-state.ts";
import { dropSave, keepSave, keptSave } from "./save-memory.ts";
import type { KeptSave, NoteAnswer } from "./save-memory.ts";

function keep(database: string, itemId: number, save: KeptSave): void {
  const key = noteKey(database, itemId);

  if (isLeft(database)) dropSave(key);
  else keepSave(key, save);
}

async function settled(
  database: string,
  itemId: number,
  sent: Readonly<NoteDraft>,
): Promise<NoteSaveResult | null> {
  const key = noteKey(database, itemId);
  const lost = keptSave(key)?.sent;
  const answer = await putNote(itemId, sent, database).catch(() => null);

  if (keptSave(key)?.sent !== sent) return answer;

  if (answer === null) keep(database, itemId, { sent, answer: null });
  else if (answer.kind === "restoring" && lost !== undefined) {
    keep(database, itemId, { sent: lost, answer: null });
  } else dropSave(key);

  if (answer?.kind === "saved" && recoverDraft(database, itemId).draft?.body === sent.body) {
    keepDraft(database, itemId, null, null);
  }

  return answer;
}

export function sendNote(database: string, itemId: number, sent: Readonly<NoteDraft>): NoteAnswer {
  const answer = settled(database, itemId, sent);

  keep(database, itemId, { sent, answer });

  return answer;
}

export function openSave(database: string, itemId: number): OpenSave | null {
  const kept = keptSave(noteKey(database, itemId));

  return kept === null ? null : { ...kept.sent, answer: kept.answer };
}

export function forgetUnanswered(database: string, itemId: number): void {
  const key = noteKey(database, itemId);

  if (keptSave(key)?.answer === null) dropSave(key);
}
