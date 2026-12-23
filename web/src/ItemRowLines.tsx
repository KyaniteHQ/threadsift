import { Fragment } from "react";

import type { ItemSort, ReadingState } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { rowFacts } from "./kept-strip.ts";
import { keyed } from "./keyed.ts";
import { postedLabel } from "./reader-text.ts";
import { dayLabel, isDate, savedLabel } from "./saved-label.ts";
import { readingProgressName } from "./text.ts";
import { TopicLink } from "./TopicLink.tsx";

function shownDate(
  { savedAt, postedAt }: Readonly<Pick<Item, "savedAt" | "postedAt">>,
  sort: ItemSort,
  now: number,
): Readonly<{ at: number; text: string }> {
  if (sort !== "posted-newest") return { at: savedAt, text: dayLabel(savedAt, now) };

  return isDate(postedAt)
    ? { at: postedAt, text: postedLabel(postedAt, now) }
    : { at: savedAt, text: savedLabel(savedAt, now) };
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

const PLACE_BREAKS = /(?<=_)|(?=\.)/u;

function Place({ name }: Readonly<{ name: string }>) {
  return (
    <bdi dir="auto">
      {keyed(name.split(PLACE_BREAKS)).map(({ key, text }) => (
        <Fragment key={key}>
          <wbr />
          {text}
        </Fragment>
      ))}
    </bdi>
  );
}

export function RowMeta({
  item,
  state,
  sort,
  now,
  id,
}: Readonly<{ item: Item; state: ReadingState; sort: ItemSort; now: number; id: string }>) {
  const { from, facts } = rowFacts(item);
  const date = shownDate(item, sort, now);

  return (
    <div className="it-meta">
      <p id={id} className="it-facts">
        <span className="it-from">
          <Place name={from} />
        </span>{" "}
        {keyed(facts).map(({ key, text }) => (
          <span key={key} className="it-fact">
            {text}{" "}
          </span>
        ))}
        <time className="it-when" dateTime={new Date(date.at).toISOString()}>
          {date.text}
        </time>
      </p>
      {state === "read" ? null : (
        <>
          <ReadingBar item={item} />
          <ReadingValue item={item} />
        </>
      )}
    </div>
  );
}

export function RowText({ item }: Readonly<{ item: Item }>) {
  return (
    <>
      {item.summary === null ? null : (
        <p className="it-sum" dir="auto">
          {item.summary}
        </p>
      )}
      {item.highlightLine === null ? null : (
        <p className="it-highlight" dir="auto">
          <q>{item.highlightLine}</q>
        </p>
      )}
    </>
  );
}

export function RowTopic({
  item: { digestTopic, digestTopicKey },
}: Readonly<{ item: Pick<Item, "digestTopic" | "digestTopicKey"> }>) {
  return digestTopic === null || digestTopicKey === null ? null : (
    <p className="it-topic">
      <TopicLink className="it-topic-link" name={digestTopic} topicKey={digestTopicKey} />
    </p>
  );
}
