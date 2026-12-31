import { useCallback, useRef } from "react";
import type { CSSProperties } from "react";

import type { CommentNode } from "../../../src/core/contract/comment-view.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE, STUB_TEXTS } from "../../../src/core/contract/reader-text.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { Icon } from "../kit/Icon.tsx";
import { useOpenOnReveal } from "./highlights-context.ts";
import { KeptComment } from "./KeptComment.tsx";
import { LoadComments } from "./LoadComments.tsx";
import { commentsSectionOf } from "./reader-sections.ts";
import type { CommentsSection } from "./reader-sections.ts";
import { repliesLabel, repliesToggleLabel } from "./reader-text.ts";
import { CommentNote } from "./ReaderNote.tsx";
import { useCommentPages } from "./use-comment-pages.ts";
import type { Branch } from "./use-comment-pages.ts";
import { useFindable } from "./use-findable.ts";

function depthStyle(depth: number): CSSProperties {
  return Object.fromEntries([["--d", depth]]);
}

function Stub({ kind }: Readonly<{ kind: keyof typeof STUB_TEXTS }>) {
  return <p className="cm-stub">{STUB_TEXTS[kind]}</p>;
}

function Node({ node, source }: Readonly<{ node: CommentNode; source: Item["source"] }>) {
  switch (node.kind) {
    case "comment":
      return <KeptComment comment={node} source={source} />;
    case "stub":
      return <Stub kind={node.reason} />;
    case "more":
      return <Stub kind="more" />;
    default:
      return node satisfies never;
  }
}

type RowProps = Readonly<{
  branch: Branch;
  load: (id: string) => void;
  source: Item["source"];
}>;

function Row({ branch: { node, deferred }, load, source }: RowProps) {
  return deferred ? (
    <LoadComments id={node.id} load={load} />
  ) : (
    <Node node={node} source={source} />
  );
}

function Replies({
  branches,
  load,
  source,
  open = true,
  unfold,
}: Readonly<
  { branches: ReadonlyArray<Branch>; open?: boolean; unfold?: () => void } & Omit<
    RowProps,
    "branch"
  >
>) {
  const list = useFindable(!open && branches.length > 0, unfold);

  if (branches.length === 0) return null;

  return (
    <ol ref={list} role="list" className="tree">
      {branches.map((branch) => (
        <li key={branch.node.id} className="cm" style={depthStyle(branch.node.depth)}>
          <div className="cm-row" tabIndex={-1}>
            <Row branch={branch} load={load} source={source} />
          </div>
          <Replies branches={branch.replies} load={load} source={source} />
        </li>
      ))}
    </ol>
  );
}

function holds({ node, replies }: Readonly<Branch>, id: string): boolean {
  return node.id === id || replies.some((reply) => holds(reply, id));
}

function FoldButton({
  node,
  open,
  toggle,
}: Readonly<{ node: CommentNode; open: boolean; toggle: () => void }>) {
  const author = node.kind === "comment" ? node.author : null;

  return (
    <button
      type="button"
      className="cm-toggle"
      aria-expanded={open}
      aria-label={repliesToggleLabel(author)}
      onClick={toggle}
    >
      <Icon name={open ? "minus" : "plus"} className="ic" />
    </button>
  );
}

function Thread({ branch, load, source, count }: RowProps & Readonly<{ count: number }>) {
  const { node, deferred, replies } = branch;
  const [open, setOpen] = useOpenOnReveal(({ key }) => holds(branch, key), true);

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, [setOpen]);

  const unfold = useCallback(() => {
    setOpen(true);
  }, [setOpen]);

  const folds = !deferred && count > 0;

  return (
    <li className={open ? "cm cm-thread" : "cm cm-thread shut"} style={depthStyle(node.depth)}>
      <div className="cm-row" tabIndex={-1}>
        <Row branch={branch} load={load} source={source} />
        {open ? null : <p className="cm-hidden">{repliesLabel(count)}</p>}
        {folds ? <FoldButton node={node} open={open} toggle={toggle} /> : null}
      </div>
      <Replies branches={replies} load={load} source={source} open={open} unfold={unfold} />
    </li>
  );
}

function CommentTree({
  item,
  section: { note, action, running },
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
  const { branches, counts, load } = useCommentPages(nodes);

  return (
    <section id={id} className="rd-comments">
      <h2 ref={heading} className="rd-h" tabIndex={-1}>
        {COMMENTS_TITLE}
      </h2>
      <CommentNote
        item={item}
        note={note}
        action={action}
        running={running}
        heading={heading}
        announce={announce}
        tryAgain={tryAgain}
      />
      {branches.length === 0 ? null : (
        <ol role="list" className="tree">
          {branches.map((branch) => (
            <Thread
              key={branch.node.id}
              branch={branch}
              load={load}
              source={item.source}
              count={counts.get(branch.node.id) ?? 0}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

export function drawsCommentText(comments: Readonly<ItemDetail["comments"]>): boolean {
  return (
    comments.view.filter !== "absent" && comments.nodes.some((node) => node.kind === "comment")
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
  const section = commentsSectionOf(detail);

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
