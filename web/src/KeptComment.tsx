import { useCallback, useEffect, useId, useRef } from "react";
import type { FocusEvent } from "react";

import type { CommentNode } from "../../src/core/contract/comment-view.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { handleOf } from "../../src/core/contract/reader-text.ts";
import { useCommentFold } from "./comment-fold.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { PostTextView } from "./post-text-module.tsx";
import { OP_LABEL, SHOW_FULL_COMMENT, SHOW_LESS, scoreLabel } from "./reader-text.ts";
import { XPostByline } from "./XPostByline.tsx";

type Comment = Extract<CommentNode, { kind: "comment" }>;

function useOpenFold(commentId: string) {
  const more = useRef<HTMLButtonElement>(null);
  const fromTop = useRef(false);
  const [open, setOpen] = useOpenOnReveal(({ key }) => key === commentId);

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, [setOpen]);

  const lessFromTop = useCallback(() => {
    fromTop.current = true;
    setOpen(false);
  }, [setOpen]);

  useEffect(() => {
    if (!open && fromTop.current) {
      fromTop.current = false;
      more.current?.focus({ preventScroll: true });
    }
  }, [open]);

  const reveal = useCallback(
    (event: Readonly<Pick<FocusEvent<HTMLElement>, "target">>) => {
      if (event.target.matches(":focus-visible")) setOpen(true);
    },
    [setOpen],
  );

  return { more, open, toggle, lessFromTop, reveal };
}

function CommentText({ comment }: Readonly<{ comment: Comment }>) {
  const box = useRef<HTMLDivElement>(null);
  const { more, open, toggle, lessFromTop, reveal } = useOpenFold(comment.id);
  const fold = useCommentFold(box);
  const bodyId = useId();

  return (
    <>
      {fold === "long" && open ? (
        <button
          type="button"
          className="btn btn-plain cm-more cm-more-top"
          aria-expanded="true"
          aria-controls={bodyId}
          onClick={lessFromTop}
        >
          {SHOW_LESS}
        </button>
      ) : null}
      <div
        ref={box}
        id={bodyId}
        className={fold !== "none" && !open ? "cm-fold folded" : "cm-fold"}
        onFocus={fold === "none" ? undefined : reveal}
      >
        <PostTextView text={comment.body} targetKey={comment.id} />
      </div>
      {fold === "none" ? null : (
        <button
          ref={more}
          type="button"
          className="btn btn-plain cm-more"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          {open ? SHOW_LESS : SHOW_FULL_COMMENT}
        </button>
      )}
    </>
  );
}

export function KeptComment({
  comment,
  source,
  op,
}: Readonly<{ comment: Comment; source: Item["source"]; op: boolean }>) {
  return (
    <div className="cm-card">
      {source === "x" && comment.author !== null ? (
        <XPostByline
          author={comment.author}
          statusId={comment.id}
          text={comment.body}
          postedAt={comment.postedAt}
        />
      ) : null}
      {(source !== "x" || op || comment.score !== null) && (
        <p className="cm-head">
          {source === "x" ? null : (
            <span className="cm-author">{handleOf(source, comment.author)}</span>
          )}
          {op ? <span className="op">{OP_LABEL}</span> : null}
          <span>{comment.score === null ? "" : scoreLabel(comment.score, source)}</span>
        </p>
      )}
      <CommentText comment={comment} />
    </div>
  );
}
