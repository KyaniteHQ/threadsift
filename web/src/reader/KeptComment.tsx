import { useCallback, useId, useRef } from "react";
import type { FocusEvent } from "react";

import type { CommentNode } from "../../../src/core/contract/comment-view.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { handleOf } from "../../../src/core/contract/reader-text.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { useCommentFold } from "./comment-fold.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { PostTextView } from "./post-text-module.tsx";
import { TEXT_CLASS } from "./reader-class.ts";
import { AUTHOR_LABEL, SHOW_FULL_COMMENT, SHOW_LESS } from "./reader-text.ts";
import { XPostByline } from "./XPostByline.tsx";

type Comment = Extract<CommentNode, { kind: "comment" }>;

const FOLDED_CLASS = `${TEXT_CLASS} max-h-[8lh] overflow-hidden mask-b-from-60%`;

function CommentText({ comment }: Readonly<{ comment: Comment }>) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useOpenOnReveal(({ key }) => key === comment.id);
  const folds = useCommentFold(box);
  const bodyId = useId();

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, [setOpen]);

  const reveal = useCallback(
    ({ target }: Readonly<Pick<FocusEvent<HTMLElement>, "target">>) => {
      if (target.matches(":focus-visible")) setOpen(true);
    },
    [setOpen],
  );

  return (
    <>
      <div
        ref={box}
        id={bodyId}
        className={folds && !open ? FOLDED_CLASS : TEXT_CLASS}
        data-folded={(folds && !open) || undefined}
        onFocus={folds ? reveal : undefined}
      >
        <PostTextView text={comment.body} targetKey={comment.id} />
      </div>
      {folds ? (
        <button
          type="button"
          className={TEXT_BUTTON_CLASS}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
        >
          {open ? SHOW_LESS : SHOW_FULL_COMMENT}
        </button>
      ) : null}
    </>
  );
}

export function KeptComment({
  comment,
  source,
}: Readonly<{ comment: Comment; source: Item["source"] }>) {
  const { author, byAuthor } = comment;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-1">
      {source === "x" && author !== null ? (
        <XPostByline
          author={author}
          statusId={comment.id}
          text={comment.body}
          postedAt={comment.postedAt}
        />
      ) : null}
      {source !== "x" || byAuthor ? (
        <p className="flex flex-wrap gap-x-3 text-meta">
          {source === "x" ? null : (
            <bdi className="font-ctl wrap-anywhere">{handleOf(source, author)}</bdi>
          )}
          {byAuthor ? <span className="text-muted">{AUTHOR_LABEL}</span> : null}
        </p>
      ) : null}
      <CommentText comment={comment} />
    </div>
  );
}
