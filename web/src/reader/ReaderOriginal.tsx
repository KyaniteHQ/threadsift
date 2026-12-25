import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { processingTitle } from "../base/text.ts";
import { FILL_NOTE, NO_POST_TEXT, NO_README, archiveNote } from "../data/reader-text.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { Comments, drawsCommentText } from "./Comments.tsx";
import { OriginalPost } from "./OriginalPost.tsx";
import type { ReportHeadings } from "./post-headings.ts";
import { postTextOf } from "./reader-sections.ts";
import type { SectionIds } from "./reader-sections.ts";
import { ReaderTokenRefused } from "./ReaderTokenRefused.tsx";
import { RepositoryBlock } from "./RepositoryBlock.tsx";

function waitsForThread(item: Readonly<Item>): boolean {
  return item.fillable && item.status !== "processing";
}

function missingTextNote(item: Readonly<Item>, hasLink: boolean): string | null {
  if (item.status === "processing") return processingTitle(item);

  if (waitsForThread(item)) return null;

  if (item.kind === "github-repo" && item.fetch === "ok") return NO_README;

  return hasLink ? null : NO_POST_TEXT;
}

export function drawsMarkdown(detail: Readonly<ItemDetail>): boolean {
  return postTextOf(detail) !== null || drawsCommentText(detail.comments);
}

type OriginalProps = Readonly<{
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  item: Item;
  detail: ItemDetail;
  now: number;
  ids: SectionIds;
  onHeadings: ReportHeadings | null;
}>;

export function Original({
  item,
  detail,
  now,
  ids,
  onHeadings,
  announce,
  tryAgain,
}: OriginalProps) {
  const text = postTextOf(detail);
  const note = text === null ? missingTextNote(item, detail.link !== null) : null;

  return (
    <div className="rd-text">
      <ReaderTokenRefused item={item} />
      {detail.repository === null ? null : (
        <RepositoryBlock repository={detail.repository} now={now} />
      )}
      {waitsForThread(item) ? <p className="rd-note">{FILL_NOTE}</p> : null}
      {detail.comments.archive === null ? null : (
        <p className="rd-note">{archiveNote(detail.comments.archive, now)}</p>
      )}
      {note === null ? null : <p className="rd-note">{note}</p>}
      {text === null ? null : (
        <OriginalPost
          item={item}
          detail={detail}
          id={ids.post}
          text={text}
          onHeadings={onHeadings}
        />
      )}
      <Comments
        announce={announce}
        tryAgain={tryAgain}
        item={item}
        detail={detail}
        id={ids.comments}
      />
    </div>
  );
}
