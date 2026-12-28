import { useEffect, useRef } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { isDate, savedLabel } from "../base/saved-label.ts";
import { SOURCE_LABELS } from "../base/text.ts";
import { postedLabel } from "../data/item-text.ts";
import { SourceLogo, hasLogo } from "../frame/SourceLogo.tsx";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { Tooltip } from "../kit/Tooltip.tsx";
import { readerFacts } from "../store/kept-strip.ts";
import { DIGEST_PENDING, READER_LOADING, WHOLE_PICTURE, digestFailureNote } from "./reader-text.ts";
import { HeadNote, Note } from "./ReaderNote.tsx";
import { DigestWait, ReaderFiled, ReaderSummary } from "./ReaderSummary.tsx";
import { useFailedPicture } from "./use-failed-picture.ts";

function ReaderMeta({ item, now }: Readonly<{ item: Item; now: number }>) {
  const { from, author, comments } = readerFacts(item);
  const { postedAt, savedAt, source } = item;

  return (
    <p className="rd-meta">
      <span className="rd-from">
        {hasLogo(source) ? <SourceLogo source={source} label={SOURCE_LABELS[source]} /> : null}
        <bdi dir="auto">{from}</bdi>
      </span>
      {author === "" ? null : <bdi dir="auto">{author}</bdi>}
      <span>{isDate(postedAt) ? postedLabel(postedAt, now) : savedLabel(savedAt, now)}</span>
      {comments === null ? null : <span className="rd-count">{comments}</span>}
    </p>
  );
}

function HeadPicture({ image: { url, alt } }: Readonly<{ image: NonNullable<Item["image"]> }>) {
  const { failed, fail } = useFailedPicture();

  return failed ? null : (
    <div className="rd-pic">
      <img src={url} alt={alt} decoding="async" onError={fail} />
      <Tooltip text={WHOLE_PICTURE}>
        <a
          className="rd-whole"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={WHOLE_PICTURE}
        />
      </Tooltip>
    </div>
  );
}

export function ReaderHead({
  item,
  detail,
  now,
  titleId,
  focusTitle,
  loading,
  tryAgain,
}: Readonly<{
  item: Item;
  detail: ItemDetail | null;
  now: number;
  titleId: string;
  focusTitle: boolean;
  loading: boolean;
  tryAgain: RetryOpened;
}>) {
  const title = useRef<HTMLHeadingElement>(null);
  const name = item.shownTitle;
  const link = detail?.link ?? null;

  useEffect(() => {
    if (focusTitle && !loading) title.current?.focus({ preventScroll: true });
  }, [focusTitle, loading]);

  return (
    <header className="rd-head" inert={loading}>
      <div className="rd-head-text">
        <h2 ref={title} id={titleId} className="rd-title" dir="auto" tabIndex={-1}>
          {name ?? shownUrl(item.normalizedUrl)}
        </h2>
        <ReaderMeta item={item} now={now} />
        <ReaderFiled
          topic={item.digestTopic}
          topicKey={item.digestTopicKey}
          digest={detail?.digest ?? null}
        />
        {link === null ? null : (
          <a className="rd-link" href={link} target="_blank" rel="noopener noreferrer">
            {shownUrl(link)}
          </a>
        )}
        <HeadNote item={item} tryAgain={tryAgain} />
      </div>
      {item.image === null ? null : <HeadPicture key={item.image.url} image={item.image} />}
    </header>
  );
}

function digestNote(item: Readonly<Item>, hasDigest: boolean): string | null {
  if (item.digestOutcome === "pending") return DIGEST_PENDING;

  if (item.digestOutcome === "failed") return digestFailureNote(item.digestFailure, hasDigest);

  return null;
}

export function Agent({
  item,
  detail,
  summaryId,
  tryAgain,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  summaryId: string;
  tryAgain: RetryOpened;
}>) {
  const note = digestNote(item, detail.digest !== null);

  if (detail.digest === null && item.digestOutcome === "pending" && item.retry === null) {
    return <DigestWait />;
  }

  if (detail.digest === null && note === null) return null;

  return (
    <div className="rd-dig">
      {detail.digest === null ? null : <ReaderSummary digest={detail.digest} id={summaryId} />}
      {note === null ? null : (
        <Note
          item={item}
          text={note}
          withRetry={item.status === "ready" && item.retry !== null}
          tryAgain={tryAgain}
        />
      )}
    </div>
  );
}

export function ReaderLoading() {
  return <span className="rd-note rd-loading">{READER_LOADING}</span>;
}
