import type { DeletionNotice } from "./deletions.ts";

export const DELETE_LABEL = "Delete";

export const UNDO_LABEL = "Undo";

export const DELETING_LABEL = "Deleting";

const DELETING = "Deleting “{title}”";

export const DELETION_TEXT = {
  waiting: DELETING,
  sending: DELETING,
  checking: "No answer yet. Checking whether “{title}” was deleted.",
  deleted: "Deleted “{title}”.",
  changed: "Couldn’t delete “{title}” because it changed.",
  processing: "Couldn’t delete “{title}” because it was still being processed.",
  failed: "Couldn’t delete “{title}”.",
  asleep: "“{title}” wasn’t deleted because this tab was asleep.",
  unknown: "Couldn’t confirm whether “{title}” was deleted.",
} as const satisfies Readonly<Record<DeletionNotice, string>>;
