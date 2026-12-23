import { z } from "zod";

import { WholeCount } from "../../src/core/contract/whole-count.ts";
import { changeDraft, readDrafts } from "./database-storage.ts";
import type { DraftPlace } from "./database-storage.ts";
import type { OldCopy } from "./draft-memory.ts";
import { readStorage } from "./storage-change.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

export interface Recovery {
  readonly read: boolean;
  readonly draft: NoteDraft | null;
  readonly old: OldCopy | null;
  readonly held: boolean;
}

export function recoverDraft(database: string, itemId: number): Recovery {
  const { read, held, copies } = readDrafts(database, itemId);

  for (const { text, old } of copies) {
    const draft = readStorage(() => DraftSchema.parse(JSON.parse(text)), null);

    if (draft !== null) return { read, draft, old, held };
  }

  return { read, draft: null, old: null, held: false };
}

export function keepDraft(
  database: string,
  itemId: number,
  draft: Readonly<NoteDraft> | null,
  old: OldCopy | null,
): DraftPlace {
  return changeDraft(database, itemId, draft === null ? null : JSON.stringify(draft), old);
}
