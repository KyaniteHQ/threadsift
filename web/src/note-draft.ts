import { z } from "zod";

import { WholeCount } from "../../src/core/contract/whole-count.ts";
import {
  readOldDraft,
  readTabDraft,
  removeOldDraft,
  removeTabDraft,
  writeTabDraft,
} from "./database-storage.ts";
import { readStorage } from "./storage-change.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

export interface OldEntry {
  readonly database: string;
  readonly itemId: number;
  readonly text: string;
}

export interface Recovery {
  readonly draft: NoteDraft | null;
  readonly oldEntry: OldEntry | null;
}

function parsed(stored: string | null): NoteDraft | null {
  return readStorage(() => (stored === null ? null : DraftSchema.parse(JSON.parse(stored))), null);
}

export function recoverDraft(database: string, itemId: number): Recovery {
  const own = parsed(readTabDraft(database, itemId));

  if (own !== null) return { draft: own, oldEntry: null };

  const text = readOldDraft(database, itemId);
  const old = parsed(text);

  return {
    draft: old,
    oldEntry: text !== null && old !== null ? { database, itemId, text } : null,
  };
}

export function keepDraft(
  database: string,
  itemId: number,
  draft: Readonly<NoteDraft> | null,
  oldEntry: Readonly<OldEntry> | null,
): boolean {
  const kept =
    draft === null
      ? removeTabDraft(database, itemId)
      : writeTabDraft(database, itemId, JSON.stringify(draft));

  if (kept && oldEntry?.database === database && oldEntry.itemId === itemId) {
    removeOldDraft(database, itemId, oldEntry.text);
  }

  return kept;
}

export function forgetDrafts(database: string, itemId: number): void {
  removeTabDraft(database, itemId);
  removeOldDraft(database, itemId);
}
