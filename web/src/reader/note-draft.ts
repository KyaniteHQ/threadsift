import { z } from "zod";

import { WholeCount } from "../../../src/core/contract/whole-count.ts";
import { readStorage } from "../base/storage-change.ts";
import { changeDraft, readDraft } from "../data/note-drafts.ts";
import type { DraftPlace } from "../data/note-drafts.ts";

const DraftSchema = z.object({ body: z.string(), revision: WholeCount });

export type NoteDraft = z.infer<typeof DraftSchema>;

export interface Recovery {
  readonly read: boolean;
  readonly draft: NoteDraft | null;
  readonly held: boolean;
}

export function recoverDraft(database: string, itemId: number): Recovery {
  const { read, held, text } = readDraft(database, itemId);
  const draft = text === null ? null : readStorage(() => DraftSchema.parse(JSON.parse(text)), null);

  return { read, draft, held: held && draft !== null };
}

export function keepDraft(
  database: string,
  itemId: number,
  draft: Readonly<NoteDraft> | null,
): DraftPlace {
  return changeDraft(database, itemId, draft === null ? null : JSON.stringify(draft));
}
