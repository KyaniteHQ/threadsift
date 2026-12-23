import type { ItemSort } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { rowStrip } from "./kept-strip.ts";
import { keyed } from "./keyed.ts";
import { isDate } from "./saved-label.ts";
import { PostedTime, SavedTime } from "./SavedTime.tsx";
import { processingTitle, readingProgressName, starsLabel } from "./text.ts";

const UNBROKEN = /^\S+$/u;

function Name({ text }: Readonly<{ text: string }>) {
  return (
    <span className={UNBROKEN.test(text) ? "it-name" : undefined}>
      <bdi dir="auto">{text}</bdi>
    </span>
  );
}

function RowDate({ item, sort, now }: Readonly<{ item: Item; sort: ItemSort; now: number }>) {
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
}: Readonly<{ item: Item; sort: ItemSort; now: number; id: string }>) {
  const handle = rowStrip(item).author;

  return (
    <p id={id} className="it-byline">
      {handle === "" ? null : <Name text={handle} />}
      <RowDate item={item} sort={sort} now={now} />
      {item.digestTopic === null ? null : <Name text={item.digestTopic} />}
      {item.stars === null ? null : <span>{starsLabel(item.stars)}</span>}
    </p>
  );
}

type Reached = Readonly<{ item: Pick<Item, "readingProgress"> }>;

export function ReadingBar({ item }: Reached) {
  const percent = item.readingProgress;

  return percent === null ? null : (
    <span
      className="it-progress"
      style={Object.fromEntries([["--progress", percent / 100]])}
      aria-hidden="true"
    />
  );
}

export function ReadingValue({ item }: Reached) {
  const percent = item.readingProgress;

  return percent === null ? null : <span className="vh">{readingProgressName(percent)}</span>;
}

export function showsSkeleton(item: Readonly<Item>): boolean {
  return item.status === "processing" && item.title === null && item.wait === null;
}

export function showsPendingLine(item: Readonly<Item>): boolean {
  return showsSkeleton(item) && item.source !== "x";
}

export function KeptStrip({ item, id }: Readonly<{ item: Item; id: string }>) {
  return (
    <p id={id} className="it-src">
      {keyed(rowStrip(item).parts).map(({ key, text }) => (
        <span key={key}>{text}</span>
      ))}
      {item.status === "processing" ? <span className="vh">{processingTitle(item)}</span> : null}
    </p>
  );
}
