import { useEffect, useRef } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { libraryPath } from "../base/address.ts";
import { keyed } from "../base/keyed.ts";
import { isDate, savedLabel } from "../base/saved-label.ts";
import { itemNameOf, postedLabel } from "../data/item-text.ts";
import { PAGE_CLASS } from "../frame/layout-class.ts";
import { SourceMark } from "../frame/SourceMark.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { PAGE_TITLE_CLASS } from "../kit/title-class.ts";
import { useFailedPicture } from "../kit/use-failed-picture.ts";
import { readerFacts } from "../store/item-who.ts";
import { READER_GRID_CLASS } from "./reader-class.ts";
import { FILED_LABEL, WHOLE_PICTURE } from "./reader-text.ts";

const NO_TAGS: ReadonlyArray<string> = [];

function Facts({ item, now }: Readonly<{ item: Item; now: number }>) {
  const { from, author, comments } = readerFacts(item);
  const { postedAt, savedAt, source } = item;

  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-meta">
      <span className="inline-flex items-center gap-2 font-ctl">
        <SourceMark source={source} />
        <bdi className="min-w-0 wrap-anywhere">{from}</bdi>
      </span>
      {author === "" ? null : <bdi className="min-w-0 wrap-anywhere">{author}</bdi>}
      <span>{isDate(postedAt) ? postedLabel(postedAt, now) : savedLabel(savedAt, now)}</span>
      {comments === null ? null : <span>{comments}</span>}
    </p>
  );
}

function Filed({
  item: { digestTopic, digestTopicKey },
  tags,
}: Readonly<{ item: Item; tags: ReadonlyArray<string> }>) {
  if (digestTopic === null && tags.length === 0) return null;

  return (
    <ul
      role="list"
      aria-label={FILED_LABEL}
      className="flex flex-wrap items-center gap-x-6 text-meta"
    >
      {digestTopic === null || digestTopicKey === null ? null : (
        <li className="min-w-0">
          <InternalLink
            className="inline-flex min-h-11 max-w-full items-center font-ctl underline decoration-2 underline-offset-4"
            to={libraryPath({ topic: digestTopicKey })}
          >
            <bdi className="min-w-0 wrap-anywhere">{digestTopic}</bdi>
          </InternalLink>
        </li>
      )}
      {keyed(tags).map(({ key, text }) => (
        <li key={key} className="min-w-0">
          <InternalLink
            className="-mx-3 inline-flex min-h-11 items-center px-3 underline decoration-1 underline-offset-4 hover:decoration-2"
            to={libraryPath({ q: text })}
          >
            <bdi className="min-w-0 wrap-anywhere">{text}</bdi>
          </InternalLink>
        </li>
      ))}
    </ul>
  );
}

function Picture({ image: { url, alt } }: Readonly<{ image: NonNullable<Item["image"]> }>) {
  const { failed, fail } = useFailedPicture();

  return failed ? null : (
    <a
      className="absolute inset-y-0 right-0 hidden w-[calc(50%-13rem)] max-w-[44rem] min-w-panel focus-visible:-outline-offset-4 lg:block"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={WHOLE_PICTURE}
    >
      <img
        className="size-full object-cover"
        src={url}
        alt={alt}
        decoding="async"
        loading="lazy"
        onError={fail}
      />
    </a>
  );
}

function focusIsFree(): boolean {
  const held = document.activeElement;

  return held === null || held === document.body || held.closest("[inert]") !== null;
}

export function ReaderHead({
  item,
  tags,
  now,
  ready,
}: Readonly<{
  item: Item;
  tags: ReadonlyArray<string> | null;
  now: number;
  ready: boolean;
}>) {
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (ready && focusIsFree()) title.current?.focus({ preventScroll: true });
  }, [ready]);

  return (
    <header className="relative bg-topic text-on-topic">
      <div
        className={`${PAGE_CLASS} ${READER_GRID_CLASS} ${item.image === null ? "" : "lg:min-h-[17rem]"}`}
      >
        <div
          className={`pt-3 pb-6 md:pt-6 md:pb-10 ${item.image === null ? "lg:col-span-2 lg:max-w-[54rem]" : ""}`}
        >
          <h1
            ref={title}
            className={`${PAGE_TITLE_CLASS} wrap-anywhere text-balance`}
            dir="auto"
            tabIndex={-1}
            data-reader-title
          >
            {itemNameOf(item)}
          </h1>
          <Facts item={item} now={now} />
          <Filed item={item} tags={tags ?? NO_TAGS} />
        </div>
      </div>
      {item.image === null ? null : <Picture key={item.image.url} image={item.image} />}
    </header>
  );
}
