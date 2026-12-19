import { MAX_ROW_BYTES } from "../../../core/contract/limits.ts";
import { refuse, refusing } from "../../../core/contract/thread-refusal.ts";
import type { ThreadRefusal } from "../../../core/contract/thread-refusal.ts";
import { isPlainCodeDrop } from "./comment-filter.ts";
import { moreNode, rowFits } from "./thread-rows.ts";
import type { ThreadNode } from "./thread-rows.ts";

export interface ParsedThread {
  readonly title: string | null;
  readonly author: string | null;
  readonly community: string | null;
  readonly postText: string | null;
  readonly postedAt: number | null;
  readonly reported: number | null;
  readonly nodes: ReadonlyArray<ThreadNode>;
}

interface Writer {
  readonly author: string | null;
  readonly authorId?: string | undefined;
}

export function isByAuthor(post: Readonly<Writer>, comment: Readonly<Writer>): boolean {
  if (post.authorId !== undefined && comment.authorId !== undefined) {
    return post.authorId === comment.authorId;
  }

  return (
    post.author !== null &&
    comment.author !== null &&
    post.author.toLowerCase() === comment.author.toLowerCase()
  );
}

export type ThreadParse<Thread extends ParsedThread = ParsedThread> =
  | { readonly kind: "thread"; readonly thread: Thread }
  | ThreadRefusal;

interface CommentEntry {
  readonly kind: "comment";
  readonly id: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly author: string;
  readonly authorId?: string | undefined;
  readonly body: string;
  readonly score: number | null;
  readonly postedAt: number | null;
}

interface MoreEntry {
  readonly kind: "more";
  readonly parentId: string | null;
  readonly depth: number;
}

export type NodeEntry = CommentEntry | MoreEntry;

export function parsing<Thread>(
  read: () => Thread,
): { readonly kind: "thread"; readonly thread: Thread } | ThreadRefusal {
  const parsed = refusing(read);

  return parsed.kind === "read" ? { kind: "thread", thread: parsed.value } : parsed;
}

function nodeOf(
  entry: Readonly<NodeEntry>,
  position: number,
  post: Readonly<Writer>,
  named: (id: string) => string,
): ThreadNode {
  if (entry.kind === "more") return moreNode(position, entry.parentId, entry.depth);

  const eligible = !isPlainCodeDrop(entry.author, entry.body);

  const node: ThreadNode = {
    id: entry.id,
    parentId: entry.parentId,
    position,
    depth: entry.depth,
    kind: "comment",
    author: entry.author,
    body: eligible ? entry.body : null,
    score: entry.score,
    postedAt: entry.postedAt,
    eligible,
    byAuthor: isByAuthor(post, entry),
  };

  if (!rowFits(node)) {
    refuse(
      `the stored row of ${named(entry.id)} is longer than ${String(MAX_ROW_BYTES)} bytes once escaped`,
    );
  }

  return node;
}

export function threadNodesOf(
  entries: ReadonlyArray<NodeEntry>,
  post: Readonly<Writer>,
  named: (id: string) => string,
): ReadonlyArray<ThreadNode> {
  return entries.map((entry, position) => nodeOf(entry, position, post, named));
}
