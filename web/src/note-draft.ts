import { z } from "zod";

import { WholeCount } from "../../src/core/contract/whole-count.ts";
import {
  readOldDraft,
  readTabDraft,
  removeOldDraft,
  removeTabDraft,
  writeTabDraft,
} from "./database-storage.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

const recoveredFromOldKey = new Map<string, string>();

const slotOf = (database: string, itemId: number) => `${database}.${String(itemId)}`;

function parsed(stored: string | null): NoteDraft | null {
  try {
    return stored === null ? null : DraftSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function draftOf(database: string, itemId: number): NoteDraft | null {
  const own = parsed(readTabDraft(database, itemId));

  if (own !== null) return own;

  const stored = readOldDraft(database, itemId);
  const old = parsed(stored);

  if (stored !== null && old !== null) recoveredFromOldKey.set(slotOf(database, itemId), stored);

  return old;
}

export function keepDraft(database: string, itemId: number, draft: Readonly<NoteDraft> | null) {
  const kept =
    draft === null
      ? removeTabDraft(database, itemId)
      : writeTabDraft(database, itemId, JSON.stringify(draft));

  const slot = slotOf(database, itemId);
  const recovered = recoveredFromOldKey.get(slot);

  if (kept && recovered !== undefined) {
    recoveredFromOldKey.delete(slot);
    removeOldDraft(database, itemId, recovered);
  }
}

export function forgetDrafts(database: string, itemId: number): void {
  removeTabDraft(database, itemId);
  removeOldDraft(database, itemId);
}
