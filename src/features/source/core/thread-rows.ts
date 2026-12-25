import { utf8Length } from "../../../core/contract/encoding.ts";
import { MAX_ROW_BYTES } from "../../../core/contract/limits.ts";

const ESCAPED_UNIT_BYTES_MAX = 6;
const OTHER_FIELD_BYTES_MAX = 1000;

export interface ThreadNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly position: number;
  readonly depth: number;
  readonly kind: "comment" | "more";
  readonly author: string | null;
  readonly body: string | null;
  readonly score: number | null;
  readonly postedAt: number | null;
  readonly eligible: boolean;
  readonly byAuthor: boolean;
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

export function rowJson(node: Readonly<ThreadNode>): string {
  return JSON.stringify({
    ...node,
    eligible: node.eligible ? 1 : 0,
    byAuthor: node.byAuthor ? 1 : 0,
  });
}

export function rowFits(node: Readonly<ThreadNode>): boolean {
  const units = [node.id, node.parentId, node.author, node.body].reduce(
    (sum, text) => sum + (text?.length ?? 0),
    0,
  );

  return (
    units * ESCAPED_UNIT_BYTES_MAX + OTHER_FIELD_BYTES_MAX <= MAX_ROW_BYTES ||
    utf8Length(rowJson(node)) <= MAX_ROW_BYTES
  );
}
