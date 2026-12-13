import { z } from "zod";

import { WholeCount } from "../../src/core/contract/whole-count.ts";
import {
  NOTE_DRAFTS,
  isEditorId,
  newEditorId,
  readEntry,
  removeEntriesOf,
  removeEntry,
  writeEntry,
} from "./database-storage.ts";
import { changeStorage } from "./storage-change.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

const EDITOR_KEY = "threadsift.note-editor";

let editor: string | undefined;

function storedEditor(): string | null {
  try {
    const stored = sessionStorage.getItem(EDITOR_KEY);

    return stored !== null && isEditorId(stored) ? stored : null;
  } catch {
    return null;
  }
}

function keptEditor(made: string): string {
  changeStorage(() => {
    sessionStorage.setItem(EDITOR_KEY, made);
  });

  return made;
}

function editorOfTab(): string {
  editor ??= storedEditor() ?? keptEditor(newEditorId());

  return editor;
}

function parsed(stored: string | null): NoteDraft | null {
  try {
    return stored === null ? null : DraftSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function draftOf(database: string, itemId: number): NoteDraft | null {
  return (
    parsed(readEntry(NOTE_DRAFTS, database, itemId, editorOfTab())) ??
    parsed(readEntry(NOTE_DRAFTS, database, itemId))
  );
}

export function keepDraft(database: string, itemId: number, draft: Readonly<NoteDraft> | null) {
  if (draft === null) removeEntry(NOTE_DRAFTS, database, itemId, editorOfTab());
  else writeEntry(NOTE_DRAFTS, database, itemId, JSON.stringify(draft), editorOfTab());

  removeEntry(NOTE_DRAFTS, database, itemId);
}

export function forgetDrafts(database: string, itemId: number): void {
  removeEntriesOf(NOTE_DRAFTS, database, itemId);
}
