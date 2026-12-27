import { isLeft } from "../data/entered-library.ts";
import { putNote } from "../data/keeping-api.ts";
import type { NoteSaveResult } from "../data/keeping-api.ts";
import { noteKey } from "../data/note-drafts.ts";
import { dropSave, keepSave, keptSave, rememberSaved } from "../data/save-memory.ts";
import type { NoteAnswer } from "../data/save-memory.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft } from "./note-draft.ts";
import type { OpenSave } from "./note-state.ts";

async function settled(
  database: string,
  itemId: number,
  sent: Readonly<NoteDraft>,
): Promise<NoteSaveResult | null> {
  const key = noteKey(database, itemId);
  const lost = keptSave(key)?.sent;
  const answer = await putNote(itemId, sent, database).catch(() => null);

  if (keptSave(key)?.sent !== sent) return answer;

  if (answer === null) keepSave(key, { sent, answer: null });
  else if (answer.kind === "restoring" && lost !== undefined) {
    keepSave(key, { sent: lost, answer: null });
  } else dropSave(key);

  if (answer?.kind === "saved") rememberSaved(key, answer.itemRevision);
  if (answer?.kind === "saved" && recoverDraft(database, itemId).draft?.body === sent.body) {
    keepDraft(database, itemId, null, null);
  }

  return answer;
}

export function sendNote(database: string, itemId: number, sent: Readonly<NoteDraft>): NoteAnswer {
  const answer = settled(database, itemId, sent);

  if (!isLeft(database)) keepSave(noteKey(database, itemId), { sent, answer });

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
