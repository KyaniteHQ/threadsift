import { useState, useCallback, useMemo } from "react";

import type { CommentNode } from "../../../src/core/contract/comment-view.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { useHighlights } from "./highlights-context.ts";
import { placeOf } from "./reading-place.ts";

const PAGE_SIZE = 32;

export interface Branch {
  readonly node: CommentNode;
  readonly deferred: boolean;
  readonly replies: ReadonlyArray<Branch>;
}

function indexThread(nodes: ReadonlyArray<CommentNode>) {
  const positions = new Map(nodes.map((node, at) => [node.id, at]));
  const first = new Map<string | null, number>();
  const next = new Map<number, number>();
  const parentOf = (node: Readonly<CommentNode>) =>
    node.parentId !== null && positions.has(node.parentId) ? node.parentId : null;

  for (let at = nodes.length - 1; at >= 0; at -= 1) {
    const node = nodes[at];
    if (node === undefined) continue;
    const parent = parentOf(node);
    const sibling = first.get(parent);
    if (sibling !== undefined) next.set(at, sibling);
    first.set(parent, at);
  }

  return { positions, first, next, parentOf };
}

function replyCounts(nodes: ReadonlyArray<CommentNode>): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();

  for (const { id, kind, parentId } of nodes.toReversed()) {
    if (parentId !== null) {
      const own = kind === "comment" ? 1 : 0;

      counts.set(parentId, (counts.get(parentId) ?? 0) + (counts.get(id) ?? 0) + own);
    }
  }

  return counts;
}

function commentPages(nodes: ReadonlyArray<CommentNode>) {
  const { positions, first, next, parentOf } = indexThread(nodes);

  function branches(pages: Readonly<ReadonlySet<number>>): Array<Branch> {
    const visible = new Set<number>();
    for (const page of pages) {
      for (
        let at = page * PAGE_SIZE;
        at < Math.min(nodes.length, (page + 1) * PAGE_SIZE);
        at += 1
      ) {
        let ancestor: number | undefined = at;
        while (ancestor !== undefined && !visible.has(ancestor)) {
          visible.add(ancestor);
          ancestor = positions.get(nodes[ancestor]?.parentId ?? "");
        }
      }
    }

    const rows = new Set(visible);
    const root = first.get(null);
    if (root !== undefined) rows.add(root);
    for (const at of visible) {
      const child = first.get(nodes[at]?.id ?? "");
      const sibling = next.get(at);
      if (child !== undefined) rows.add(child);
      if (sibling !== undefined) rows.add(sibling);
    }

    const children = new Map<string | null, Array<Branch>>();
    const replies = (id: string | null): Array<Branch> => {
      const list = children.get(id) ?? [];
      children.set(id, list);
      return list;
    };
    for (const at of [...rows].toSorted((a, b) => a - b)) {
      const node = nodes[at];
      if (node !== undefined) {
        replies(parentOf(node)).push({
          node,
          deferred: !pages.has(Math.floor(at / PAGE_SIZE)),
          replies: replies(node.id),
        });
      }
    }
    return replies(null);
  }

  return { pageOf: (id: string) => Math.floor((positions.get(id) ?? 0) / PAGE_SIZE), branches };
}

export function useCommentPages(nodes: ReadonlyArray<CommentNode>, itemId: number) {
  const database = useLoadedDatabase();
  const { reveal } = useHighlights();
  const thread = useMemo(() => commentPages(nodes), [nodes]);
  const counts = useMemo(() => replyCounts(nodes), [nodes]);
  const [pages, setPages] = useState(() => {
    const anchor = placeOf({ database, itemId });
    const target =
      anchor?.comment ??
      (anchor !== null && anchor.text !== ""
        ? nodes.find((node) => node.kind === "comment" && node.body.includes(anchor.text))?.id
        : undefined);
    return new Set([0, thread.pageOf(target ?? "")]);
  });

  const load = useCallback(
    (id: string): void => {
      setPages((previous) => new Set(previous).add(thread.pageOf(id)));
    },
    [thread],
  );

  if (reveal !== null && !pages.has(thread.pageOf(reveal.key))) load(reveal.key);
  const branches = useMemo(() => thread.branches(pages), [thread, pages]);
  return { branches, counts, load };
}
