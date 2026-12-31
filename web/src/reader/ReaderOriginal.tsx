import { isTextDoubt } from "../../../src/core/contract/fetch-results.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isXReaderFailure } from "../../../src/core/contract/x-read-note.ts";
import { settingPath } from "../base/address.ts";
import { processingTitle } from "../base/text.ts";
import { NO_X_READER } from "../base/x-text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { readTargetOf } from "../paste/use-paste.ts";
import { Comments, drawsCommentText } from "./Comments.tsx";
import { needsXReader, officialPostOf } from "./official-box.ts";
import { OfficialBox } from "./OfficialBox.tsx";
import { OriginalPost } from "./OriginalPost.tsx";
import { PastedText } from "./PastedText.tsx";
import type { ReportHeadings } from "./post-headings.ts";
import { postTextOf } from "./reader-sections.ts";
import type { SectionIds } from "./reader-sections.ts";
import { NO_POST_TEXT, NO_README, TEXT_LOST, picturesMissingText } from "./reader-text.ts";
import { Note } from "./ReaderNote.tsx";
import { ReaderTokenRefused } from "./ReaderTokenRefused.tsx";
import { RepositoryBlock } from "./RepositoryBlock.tsx";

function ConnectReader() {
  const { bot, or, api, why } = NO_X_READER;

  return (
    <p className="rd-note">
      <InternalLink to={settingPath("grok-bot")}>{bot}</InternalLink>
      {or}
      <InternalLink to={settingPath("x-posts")}>{api}</InternalLink>
      {why}
    </p>
  );
}

function missingTextNote(item: Readonly<Item>): string | null {
  if (item.source === "reddit") return null;

  if (item.status === "processing") return processingTitle(item);

  if (needsXReader(item) || isXReaderFailure(item.xNote)) return null;

  if (isTextDoubt(item.fetch)) return null;

  if (item.kind === "github-repo" && item.fetch === "ok") return NO_README;

  return NO_POST_TEXT;
}

export function drawsMarkdown(detail: Readonly<ItemDetail>): boolean {
  return postTextOf(detail) !== null || drawsCommentText(detail.comments);
}

type OriginalProps = Readonly<{
  announce: (text: string) => void;
  reload: () => void;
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
  reload,
  tryAgain,
}: OriginalProps) {
  const text = postTextOf(detail);
  const post = officialPostOf(item);
  const note = text === null && !detail.textLost ? missingTextNote(item) : null;

  return (
    <div className="rd-text">
      <ReaderTokenRefused item={item} />
      {detail.repository === null ? null : (
        <RepositoryBlock repository={detail.repository} now={now} />
      )}
      {note === null ? null : <p className="rd-note">{note}</p>}
      {detail.textLost ? (
        <Note
          item={item}
          text={TEXT_LOST}
          target={item.status === "ready" ? readTargetOf(item) : null}
          tryAgain={tryAgain}
        />
      ) : null}
      <OwnerOnly>
        {item.source === "reddit" ? (
          <PastedText key={item.id} detail={detail} reload={reload} announce={announce} />
        ) : null}
        {needsXReader(item) ? <ConnectReader /> : null}
      </OwnerOnly>
      {text === null ? null : (
        <OriginalPost
          item={item}
          detail={detail}
          id={ids.post}
          text={text}
          onHeadings={onHeadings}
        />
      )}
      {item.source === "article" && detail.picturesMissing > 0 ? (
        <p className="rd-note">{picturesMissingText(detail.picturesMissing)}</p>
      ) : null}
      {post === null ? null : <OfficialBox key={post.src} post={post} url={item.originalUrl} />}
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
