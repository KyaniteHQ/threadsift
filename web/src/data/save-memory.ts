import type { SaveNoteRequest } from "../../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "./keeping-api.ts";

export type NoteAnswer = Readonly<Promise<NoteSaveResult | null>>;

interface KeptSave {
  readonly sent: Readonly<SaveNoteRequest>;
  readonly answer: NoteAnswer | null;
}

const saves = new Map<string, KeptSave>();

export function keptSave(key: string): KeptSave | null {
  return saves.get(key) ?? null;
}

export function keepSave(key: string, save: KeptSave): void {
  saves.set(key, save);
}

export function dropSave(key: string): void {
  saves.delete(key);
}

const savedRevisions = new Map<string, number>();

export function rememberSaved(key: string, itemRevision: number): void {
  savedRevisions.set(key, itemRevision);
}

export function readBeforeSave(key: string, itemRevision: number): boolean {
  const saved = savedRevisions.get(key);

  savedRevisions.delete(key);

  return saved !== undefined && itemRevision < saved;
}

export function dropSavesWhere(drops: (key: string) => boolean): void {
  for (const key of saves.keys()) {
    if (drops(key)) saves.delete(key);
  }

  for (const key of savedRevisions.keys()) {
    if (drops(key)) savedRevisions.delete(key);
  }
}
