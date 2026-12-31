import { useCallback } from "react";
import type { ReactNode } from "react";

import type { CommentNode } from "../../../src/core/contract/comment-view.ts";
import type { FromComment } from "../../../src/core/contract/digest-schema.ts";
import type { Source } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import {
  FROM_COMMENTS_LABEL,
  KEY_POINTS_LABEL,
  handleOf,
} from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { useHighlights } from "./highlights-context.ts";
import { ReaderSection } from "./ReaderSection.tsx";

function Points({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ul role="list" className="grid gap-3 font-read text-points leading-ui wrap-anywhere">
      {children}
    </ul>
  );
}

function CommentLine({
  line: { comment, text },
  author,
}: Readonly<{ line: FromComment; author: string | null }>) {
  const { showComment } = useHighlights();

  const show = useCallback(() => {
    showComment(comment);
  }, [comment, showComment]);

  return (
    <li>
      <p dir="auto">{text}</p>
      {author === null ? null : (
        <button
          type="button"
          className="inline-flex min-h-11 items-center font-ui text-meta text-muted underline decoration-1 underline-offset-4 hover:text-text"
          onClick={show}
        >
          <bdi>{author}</bdi>
        </button>
      )}
    </li>
  );
}

function authorOf(nodes: ReadonlyArray<CommentNode>, id: string, source: Source): string | null {
  const node = nodes.find((each) => each.id === id);

  return node?.kind === "comment" ? handleOf(source, node.author) || null : null;
}

export function ReaderDigest({
  digest,
  comments: { nodes },
  source,
}: Pick<ItemDetail, "comments" | "digest"> & { readonly source: Source }) {
  if (digest === null) return null;

  const { keyPoints, fromComments } = digest;

  return (
    <>
      {keyPoints.length === 0 ? null : (
        <ReaderSection name={KEY_POINTS_LABEL}>
          <Points>
            {keyed(keyPoints).map(({ key, text }) => (
              <li key={key} dir="auto" className="flex gap-3">
                <span aria-hidden="true" className="mt-[0.6em] size-1.5 shrink-0 bg-text" />
                <span className="min-w-0">{text}</span>
              </li>
            ))}
          </Points>
        </ReaderSection>
      )}
      {fromComments.length === 0 ? null : (
        <ReaderSection name={FROM_COMMENTS_LABEL}>
          <Points>
            {fromComments.map((line) => (
              <CommentLine
                key={`${line.comment} ${line.text}`}
                line={line}
                author={authorOf(nodes, line.comment, source)}
              />
            ))}
          </Points>
        </ReaderSection>
      )}
    </>
  );
}
