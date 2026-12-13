import { z } from "zod";

import { WholeCount } from "../../src/core/contract/whole-count.ts";
import {
  NOTE_DRAFTS,
  readEditorDraft,
  readEntry,
  removeEditorDraft,
  removeEntriesOf,
  removeEntry,
  writeEditorDraft,
} from "./database-storage.ts";
import { editorOfDocument } from "./note-editor.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

const recoveredFromOldKey = new Set<string>();

const slotOf = (database: string, itemId: number) => `${database}.${String(itemId)}`;

function parsed(stored: string | null): NoteDraft | null {
  try {
    return stored === null ? null : DraftSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function draftOf(database: string, itemId: number): NoteDraft | null {
  const own = parsed(readEditorDraft(database, itemId, editorOfDocument()));

  if (own !== null) return own;

  const old = parsed(readEntry(NOTE_DRAFTS, database, itemId));

  if (old !== null) recoveredFromOldKey.add(slotOf(database, itemId));

  return old;
}

export function keepDraft(database: string, itemId: number, draft: Readonly<NoteDraft> | null) {
  const kept =
    draft === null
      ? removeEditorDraft(database, itemId, editorOfDocument())
      : writeEditorDraft(database, itemId, editorOfDocument(), JSON.stringify(draft));

  if (kept && recoveredFromOldKey.delete(slotOf(database, itemId))) {
    removeEntry(NOTE_DRAFTS, database, itemId);
  }
}

export function forgetDrafts(database: string, itemId: number): void {
  removeEntriesOf(NOTE_DRAFTS, database, itemId);
}
