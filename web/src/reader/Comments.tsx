import { useCallback, useRef } from "react";

import type { CommentNode } from "../../../src/core/contract/comment-view.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { COMMENTS_TITLE, STUB_TEXTS } from "../../../src/core/contract/reader-text.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { CommentNote } from "./CommentNote.tsx";
import { commentsSectionOf } from "./comments-section.ts";
import type { CommentsSection } from "./comments-section.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { KeptComment } from "./KeptComment.tsx";
import { LoadComments } from "./LoadComments.tsx";
import { NOTE_CLASS } from "./reader-class.ts";
import { REPLIES_TO, repliesLabel } from "./reader-text.ts";
import { ReaderSection } from "./ReaderSection.tsx";
import { useCommentPages } from "./use-comment-pages.ts";
import type { Branch } from "./use-comment-pages.ts";

const DEEPEST_INDENT = 4;

const THREADS_CLASS = "mt-6 grid grid-cols-1 gap-8 first:mt-0";

const REPLIES_CLASS = "mt-6 grid grid-cols-1 gap-6";

function Stub({ kind }: Readonly<{ kind: keyof typeof STUB_TEXTS }>) {
  return <p className={NOTE_CLASS}>{STUB_TEXTS[kind]}</p>;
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
  return (
    <div tabIndex={-1} className="outline-none" data-comment={node.id}>
      {deferred ? <LoadComments id={node.id} load={load} /> : <Node node={node} source={source} />}
    </div>
  );
}

function Replies({
  branches,
  load,
  source,
}: Readonly<{ branches: ReadonlyArray<Branch> } & Omit<RowProps, "branch">>) {
  if (branches.length === 0) return null;

  return (
    <ol role="list" className={REPLIES_CLASS}>
      {branches.map((branch) => (
        <li
          key={branch.node.id}
          className={branch.node.depth <= DEEPEST_INDENT ? "ps-5 md:ps-8" : undefined}
        >
          <Row branch={branch} load={load} source={source} />
          <Replies branches={branch.replies} load={load} source={source} />
        </li>
      ))}
    </ol>
  );
}

function holds({ node, replies }: Readonly<Branch>, id: string): boolean {
  return node.id === id || replies.some((reply) => holds(reply, id));
}

function Fold({
  node,
  count,
  open,
  toggle,
}: Readonly<{ node: CommentNode; count: number; open: boolean; toggle: () => void }>) {
  const author = node.kind === "comment" ? node.author : null;

  return (
    <button type="button" className={TEXT_BUTTON_CLASS} aria-expanded={open} onClick={toggle}>
      {repliesLabel(count)}
      {author === null ? null : (
        <span className="sr-only">
          {REPLIES_TO} <bdi>{author}</bdi>
        </span>
      )}
      <Icon name="chevron" className={open ? "size-4 rotate-180" : "size-4"} />
    </button>
  );
}

function Thread({ branch, load, source, count }: RowProps & Readonly<{ count: number }>) {
  const { node, deferred, replies } = branch;
  const [open, setOpen] = useOpenOnReveal(({ key }) => holds(branch, key), true);

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, [setOpen]);

  return (
    <li>
      <Row branch={branch} load={load} source={source} />
      {!deferred && count > 0 ? (
        <Fold node={node} count={count} open={open} toggle={toggle} />
      ) : null}
      {open ? <Replies branches={replies} load={load} source={source} /> : null}
    </li>
  );
}

function CommentTree({
  item,
  section: { note, action, running },
  announce,
  tryAgain,
  nodes,
}: Readonly<{
  item: Item;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  section: CommentsSection;
  nodes: ReadonlyArray<CommentNode>;
}>) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { branches, counts, load } = useCommentPages(nodes);

  return (
    <ReaderSection name={COMMENTS_TITLE} heading={heading}>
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
        <ol role="list" className={THREADS_CLASS}>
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
    </ReaderSection>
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
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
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
    />
  );
}
