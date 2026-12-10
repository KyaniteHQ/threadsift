import { useRef } from "react";
import type { CSSProperties } from "react";

import type { CommentNode } from "../../src/core/contract/comment-view.ts";
import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE, CONTEXT_LABEL, STUB_TEXTS } from "../../src/core/contract/reader-text.ts";
import { KeptComment } from "./KeptComment.tsx";
import { LoadComments } from "./LoadComments.tsx";
import { commentsSectionOf } from "./reader-sections.ts";
import type { CommentsSection } from "./reader-sections.ts";
import { countLabel, isSameHandle } from "./reader-text.ts";
import { CommentNote } from "./ReaderNote.tsx";
import { useCommentPages } from "./use-comment-pages.ts";
import type { Branch } from "./use-comment-pages.ts";
import type { RetryOpened } from "./use-list-actions.ts";

function depthStyle(depth: number): CSSProperties {
  return Object.fromEntries([["--d", depth]]);
}

function Stub({ kind }: Readonly<{ kind: keyof typeof STUB_TEXTS }>) {
  const text = STUB_TEXTS[kind];

  return (
    <div className="cm-stub">
      {kind === "more" ? null : <span className="cm-ctx">{CONTEXT_LABEL}</span>}
      <span className="cm-prev" title={text}>
        {text}
      </span>
    </div>
  );
}

function Node({
  node,
  source,
  op,
}: Readonly<{ node: CommentNode; source: Item["source"]; op: boolean }>) {
  switch (node.kind) {
    case "comment":
      return <KeptComment comment={node} source={source} op={op} />;
    case "stub":
      return <Stub kind={node.reason} />;
    case "more":
      return <Stub kind="more" />;
    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
}

function classesOf(node: Readonly<CommentNode>, first: boolean): string {
  return [
    "cm",
    ...(node.depth === 0 && !first ? ["top"] : []),
    ...(node.depth > 2 ? ["deep"] : []),
  ].join(" ");
}

function Branches({
  branches,
  load,
  owner,
  first,
}: Readonly<{
  branches: ReadonlyArray<Branch>;
  load: (id: string) => void;
  owner: Readonly<Pick<Item, "author" | "source">>;
  first: boolean;
}>) {
  return (
    <ol role="list" className="tree">
      {branches.map(({ node, deferred, replies }, index) => (
        <li
          key={node.id}
          className={classesOf(node, first && index === 0)}
          style={depthStyle(node.depth)}
        >
          <div className="cm-row" tabIndex={-1}>
            {deferred ? (
              <LoadComments id={node.id} load={load} />
            ) : (
              <Node
                node={node}
                source={owner.source}
                op={node.kind === "comment" && isSameHandle(node.author, owner.author)}
              />
            )}
          </div>
          {replies.length === 0 ? null : (
            <Branches load={load} branches={replies} owner={owner} first={false} />
          )}
        </li>
      ))}
    </ol>
  );
}

function CommentTree({
  item,
  section: { counts, note, action },
  announce,
  tryAgain,
  nodes,
  id,
}: Readonly<{
  item: Item;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  section: CommentsSection;
  nodes: ReadonlyArray<CommentNode>;
  id: string;
}>) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { branches, load } = useCommentPages(nodes, item.id);

  return (
    <section id={id} className="rd-comments">
      <div className="rd-sec-h">
        <h3 ref={heading} className="rd-h" tabIndex={-1}>
          {COMMENTS_TITLE}
        </h3>
        {counts === null ? null : <p className="rd-count">{countLabel(counts, "heading")}</p>}
      </div>
      <CommentNote
        item={item}
        note={note}
        action={action}
        heading={heading}
        announce={announce}
        tryAgain={tryAgain}
      />
      {branches.length === 0 ? null : (
        <Branches load={load} branches={branches} owner={item} first />
      )}
    </section>
  );
}

export function drawsCommentText(comments: Readonly<ItemDetail["comments"]>): boolean {
  return (
    commentsSectionOf(comments.view) !== null &&
    comments.nodes.some((node) => node.kind === "comment")
  );
}

export function Comments({
  item,
  detail,
  announce,
  tryAgain,
  id,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  id: string;
}>) {
  const section = commentsSectionOf(detail.comments.view);

  return section === null ? null : (
    <CommentTree
      key={item.id}
      item={item}
      section={section}
      tryAgain={tryAgain}
      announce={announce}
      nodes={detail.comments.nodes}
      id={id}
    />
  );
}
