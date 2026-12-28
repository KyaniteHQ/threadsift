import type { CommentRow } from "../../../core/contract/comment-view.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { MAX_ROW_BYTES } from "../../../core/contract/limits.ts";

const ESCAPED_UNIT_BYTES_MAX = 6;
const OTHER_FIELD_BYTES_MAX = 1000;

export interface ThreadNode extends Pick<
  CommentRow,
  "id" | "parentId" | "depth" | "kind" | "author" | "body" | "postedAt" | "eligible" | "byAuthor"
> {
  readonly position: number;
  readonly score: number | null;
}

export function moreNode(position: number, parentId: string | null, depth: number): ThreadNode {
  return {
    id: `more_${String(position)}`,
    parentId,
    position,
    depth,
    kind: "more",
    author: null,
    body: null,
    score: null,
    postedAt: null,
    eligible: false,
    byAuthor: false,
  };
}

export function rowFits(node: Readonly<ThreadNode>): boolean {
  const units = [node.id, node.parentId, node.author, node.body].reduce(
    (sum, text) => sum + (text?.length ?? 0),
    0,
  );

  return (
    units * ESCAPED_UNIT_BYTES_MAX + OTHER_FIELD_BYTES_MAX <= MAX_ROW_BYTES ||
    utf8Length(JSON.stringify(node)) <= MAX_ROW_BYTES
  );
}
