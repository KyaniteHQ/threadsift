import { putNote } from "./keeping-api.ts";
import type { NoteSaveResult } from "./keeping-api.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft } from "./note-draft.ts";
import type { OpenSave } from "./note-state.ts";

type NoteAnswer = Promise<NoteSaveResult | null>;

interface Kept {
  readonly sent: Readonly<NoteDraft>;
  readonly answer: NoteAnswer | null;
}

const saves = new Map<string, Kept>();

function keyOf(database: string, itemId: number): string {
  return `${database}.${String(itemId)}`;
}

async function settled(
  database: string,
  itemId: number,
  sent: Readonly<NoteDraft>,
): Promise<NoteSaveResult | null> {
  const key = keyOf(database, itemId);
  const lost = saves.get(key)?.sent;
  const answer = await putNote(itemId, sent, database).catch(() => null);

  if (saves.get(key)?.sent !== sent) return answer;

  if (answer === null) saves.set(key, { sent, answer: null });
  else if (answer.kind === "restoring" && lost !== undefined) {
    saves.set(key, { sent: lost, answer: null });
  } else saves.delete(key);

  if (answer?.kind === "saved" && recoverDraft(database, itemId).draft?.body === sent.body) {
    keepDraft(database, itemId, null, null);
  }

  return answer;
}

export function sendNote(database: string, itemId: number, sent: Readonly<NoteDraft>): void {
  const answer = settled(database, itemId, sent);

  saves.set(keyOf(database, itemId), { sent, answer });
}

export function forgetSaves(): void {
  saves.clear();
}

export function runningSave(database: string, itemId: number): NoteAnswer | null {
  return saves.get(keyOf(database, itemId))?.answer ?? null;
}

export function openSave(database: string, itemId: number): OpenSave | null {
  const kept = saves.get(keyOf(database, itemId));

  return kept === undefined ? null : { ...kept.sent, running: kept.answer !== null };
}

export function forgetUnanswered(database: string, itemId: number): void {
  if (runningSave(database, itemId) === null) saves.delete(keyOf(database, itemId));
}
