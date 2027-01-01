import { useEffect, useRef } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { languageOf } from "../base/language.ts";
import { isDate, savedLabel } from "../base/saved-label.ts";
import { SOURCE_LABELS } from "../base/text.ts";
import { itemNameOf, postedLabel } from "../data/item-text.ts";
import { useShell } from "../frame/shell-context.ts";
import { SourceLogo, hasLogo } from "../frame/SourceLogo.tsx";
import { stylePartsOf } from "../frame/style-parts.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { Tooltip } from "../kit/Tooltip.tsx";
import { retryTargetOf } from "../paste/use-paste.ts";
import { readerFacts } from "../store/kept-strip.ts";
import { holdsDigestLines } from "./reader-sections.ts";
import type { SectionIds } from "./reader-sections.ts";
import { DIGEST_PENDING, READER_LOADING, WHOLE_PICTURE, digestFailureNote } from "./reader-text.ts";
import { DigestWait, ReaderDigest, ReaderFiled } from "./ReaderDigest.tsx";
import { HeadNote, Note } from "./ReaderNote.tsx";
import type { ShownTag } from "./Tags.tsx";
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
      <img src={url} alt={alt} decoding="async" fetchPriority="high" onError={fail} />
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

function shownTags(item: Readonly<Item>, detail: ItemDetail | null): ReadonlyArray<ShownTag> {
  const { tags } = detail ?? item;

  return tags.map((name, at) => ({ name, key: detail?.tagKeys[at] ?? null }));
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
  const { pictureFirst } = stylePartsOf(useShell().look);

  const picture =
    item.image === null ? null : <HeadPicture key={item.image.url} image={item.image} />;

  useEffect(() => {
    if (focusTitle && !loading) title.current?.focus({ preventScroll: true });
  }, [focusTitle, loading]);

  return (
    <header className="rd-head" inert={loading}>
      {pictureFirst ? picture : null}
      <div key="text" className="rd-head-text">
        <h1
          ref={title}
          id={titleId}
          className="rd-title"
          dir="auto"
          lang={languageOf(item.digestLanguage)}
          tabIndex={-1}
        >
          {itemNameOf(item)}
        </h1>
        <ReaderMeta item={item} now={now} />
        <ReaderFiled
          topic={item.digestTopic}
          topicKey={item.digestTopicKey}
          tags={shownTags(item, detail)}
        />
        <HeadNote item={item} tryAgain={tryAgain} />
      </div>
      {pictureFirst ? null : picture}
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
  ids,
  tryAgain,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  ids: SectionIds;
  tryAgain: RetryOpened;
}>) {
  const note = digestNote(item, detail.digest !== null);

  if (detail.digest === null && item.digestOutcome === "pending" && item.retry === null) {
    return <DigestWait />;
  }

  if (!holdsDigestLines(detail) && note === null) return null;

  return (
    <div className="rd-dig">
      {detail.digest === null ? null : (
        <ReaderDigest digest={detail.digest} language={item.digestLanguage} ids={ids} />
      )}
      {note === null ? null : (
        <Note
          item={item}
          text={note}
          target={item.status === "ready" && item.retry !== null ? retryTargetOf(item) : null}
          tryAgain={tryAgain}
        />
      )}
    </div>
  );
}

export function ReaderLoading() {
  return <span className="rd-note rd-loading">{READER_LOADING}</span>;
}
