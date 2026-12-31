import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { ALL_REMOVED, NONE_KEPT, UNFILTERED_NOTES, commentsReadLabel } from "./reader-text.ts";

export interface CommentsSection {
  readonly note: string | null;
  readonly action: "digest" | "provider" | null;
  readonly running: boolean;
}

export function commentsSectionOf({
  comments: { view, received },
  digest,
}: Readonly<ItemDetail>): CommentsSection | null {
  switch (view.filter) {
    case "absent":
      return null;
    case "removed":
      return { note: ALL_REMOVED, action: null, running: false };
    case "unfiltered":
      return {
        note: UNFILTERED_NOTES[view.cause],
        action: view.action ?? null,
        running: view.cause === "pending",
      };
    case "kept":
    case "nothing-kept": {
      const read = commentsReadLabel(digest?.commentsRead, received);
      const note = view.filter === "kept" ? read : [NONE_KEPT, read].filter(Boolean).join(" ");
      return { note, action: null, running: false };
    }
    default:
      return view satisfies never;
  }
}
