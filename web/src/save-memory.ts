import type { SaveNoteRequest } from "../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "./keeping-api.ts";

export type NoteAnswer = Readonly<Promise<NoteSaveResult | null>>;

interface KeptSave {
  readonly sent: Readonly<SaveNoteRequest>;
  readonly answer: NoteAnswer | null;
}

export const keptSaves = new Map<string, KeptSave>();
