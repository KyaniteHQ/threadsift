import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { keyed } from "../base/keyed.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { dayLabel, isDate, savedLabel } from "../base/saved-label.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { postedLabel } from "../data/item-text.ts";
import { TopicLink } from "../frame/TopicLink.tsx";
import { rowFacts } from "../store/kept-strip.ts";
import { NEW_LABEL } from "../store/view-text.ts";
import { QuoteLine } from "./QuoteLine.tsx";
import { WithBreaks } from "./WithBreaks.tsx";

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

const PLACE_BREAKS = /(?<=_)|(?=\.)/u;

function Place({ name }: Readonly<{ name: string }>) {
  return (
    <bdi dir="auto">
      <WithBreaks text={name} at={PLACE_BREAKS} />
    </bdi>
  );
}

export function RowMeta({
  item,
  sort,
  now,
  id,
}: Readonly<{ item: Item; sort: ItemSort; now: number; id: string }>) {
  const { from, facts } = rowFacts(item);
  const date = shownDate(item, sort, now);

  return (
    <div className="it-meta">
      <p id={id} className="it-facts">
        <span className="it-from">
          <Place name={from} />
        </span>{" "}
        <span className="it-rest">
          <time className="it-when" dateTime={new Date(date.at).toISOString()}>
            {date.text}
          </time>{" "}
          {keyed(facts).map(({ key, text }) => (
            <span key={key} className="it-fact">
              {text}{" "}
            </span>
          ))}
        </span>
        {item.opened ? null : (
          <OwnerOnly>
            <span className="vh"> {NEW_LABEL}</span>
          </OwnerOnly>
        )}
      </p>
    </div>
  );
}

export function RowHighlight({ item: { highlightLine } }: Readonly<{ item: Item }>) {
  return highlightLine === null ? null : (
    <p className="it-highlight" dir="auto" lang={UNKNOWN_LANGUAGE}>
      <q>
        <QuoteLine text={highlightLine} />
      </q>
    </p>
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
