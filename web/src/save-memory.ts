import type { SaveNoteRequest } from "../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "./keeping-api.ts";

export type NoteAnswer = Readonly<Promise<NoteSaveResult | null>>;

export interface KeptSave {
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

export function dropSavesWhere(drops: (key: string) => boolean): void {
  for (const key of saves.keys()) {
    if (drops(key)) saves.delete(key);
  }
}
