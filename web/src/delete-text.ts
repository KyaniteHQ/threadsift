import type { DeletionNotice } from "./deletions.ts";
import { filled } from "./filled.ts";

export const DELETE_LABEL = "Delete";

export const UNDO_LABEL = "Undo";

const DELETED = "Deleted “{title}”";

const DELETION_TEXT = {
  waiting: DELETED,
  sending: DELETED,
  checking: "No answer yet. Checking whether “{title}” was deleted.",
  deleted: "“{title}” is deleted.",
  changed: "This deletion did not go through: “{title}” has changed.",
  processing: "This deletion did not go through: “{title}” was still being processed.",
  failed: "The deletion of “{title}” did not go through.",
  asleep: "The deletion of “{title}” was cancelled, because this tab was asleep.",
  unknown: "It is not known yet whether “{title}” was deleted.",
} as const satisfies Readonly<Record<DeletionNotice, string>>;

export function deletionText(notice: DeletionNotice, title: string): string {
  return filled(DELETION_TEXT[notice], { title });
}
