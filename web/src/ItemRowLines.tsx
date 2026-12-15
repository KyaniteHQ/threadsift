import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { Icon } from "./Icon.tsx";
import { keptBarStyle, rowStrip } from "./kept-strip.ts";
import { keyed } from "./keyed.ts";
import { isDate } from "./saved-label.ts";
import { PostedTime, SavedTime } from "./SavedTime.tsx";
import { Tags } from "./Tags.tsx";
import { processingTitle, readingProgressName, readingTimeLabel, starsLabel } from "./text.ts";

const UNBROKEN = /^\S+$/u;

function Name({ text }: Readonly<{ text: string }>) {
  return (
    <span className={UNBROKEN.test(text) ? "it-name" : undefined}>
      <bdi dir="auto">{text}</bdi>
    </span>
  );
}

function RowDate({ item, sort, now }: Readonly<{ item: ListItem; sort: ItemSort; now: number }>) {
  const { postedAt } = item;

  return sort === "posted-newest" && isDate(postedAt) ? (
    <PostedTime postedAt={postedAt} now={now} />
  ) : (
    <SavedTime savedAt={item.savedAt} now={now} />
  );
}

export function Byline({
  item,
  sort,
  now,
  id,
}: Readonly<{ item: ListItem; sort: ItemSort; now: number; id: string }>) {
  const handle = rowStrip(item).author;

  return (
    <p id={id} className="it-byline">
      {handle === "" ? null : <Name text={handle} />}
      <RowDate item={item} sort={sort} now={now} />
      {item.articleWords === null ? null : <span>{readingTimeLabel(item.articleWords)}</span>}
      {item.digestTopic === null ? null : <Name text={item.digestTopic} />}
      {item.stars === null ? null : <span>{starsLabel(item.stars)}</span>}
    </p>
  );
}

export function KeptBar({ item }: Readonly<{ item: ListItem }>) {
  return <span className="it-share" style={keptBarStyle(item)} aria-hidden="true" />;
}

function ReadingBar({ item }: Readonly<{ item: ListItem }>) {
  const percent = item.readingProgress;

  return percent === null ? null : (
    <span
      className="it-progress"
      style={Object.fromEntries([["--progress", percent / 100]])}
      aria-hidden="true"
    />
  );
}

export function ReadingValue({ item }: Readonly<{ item: ListItem }>) {
  const percent = item.readingProgress;

  return percent === null ? null : <span className="vh">{readingProgressName(percent)}</span>;
}

export function RowBars({ item }: Readonly<{ item: ListItem }>) {
  return (
    <>
      <KeptBar item={item} />
      <ReadingBar item={item} />
    </>
  );
}

export function showsPendingLine(item: Readonly<ListItem>): boolean {
  return item.status === "processing" && item.wait === null && item.source !== "x";
}

export function KeptStrip({ item, id }: Readonly<{ item: ListItem; id: string }>) {
  return (
    <p id={id} className="it-src">
      {keyed(rowStrip(item).parts).map(({ key, text }) => (
        <span key={key}>{text}</span>
      ))}
      {item.status === "processing" ? (
        <>
          {showsPendingLine(item) ? null : <Icon name="spin" className="ic ic-s proc-ic spin" />}
          <span className="vh">{processingTitle(item)}</span>
        </>
      ) : null}
    </p>
  );
}

export function RowDigest({
  item,
  showSummary,
}: Readonly<{ item: ListItem; showSummary: boolean }>) {
  return (
    <>
      <Tags tags={item.tags} />
      {showSummary && item.summary !== null && (
        <p className="it-summary" dir="auto">
          {item.summary}
        </p>
      )}
    </>
  );
}
