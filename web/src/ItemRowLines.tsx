import type { ListItem } from "../../src/core/contract/item-wire.ts";
import { Icon } from "./Icon.tsx";
import { keptBarStyle, rowStrip } from "./kept-strip.ts";
import { keyed } from "./keyed.ts";
import { SavedTime } from "./SavedTime.tsx";
import { Tags } from "./Tags.tsx";
import { processingTitle, starsLabel } from "./text.ts";

const WORDS_PER_MINUTE = 238;

const UNBROKEN = /^\S+$/u;

function Name({ text }: Readonly<{ text: string }>) {
  return (
    <span className={UNBROKEN.test(text) ? "it-name" : undefined}>
      <bdi dir="auto">{text}</bdi>
    </span>
  );
}

export function Byline({ item, now, id }: Readonly<{ item: ListItem; now: number; id: string }>) {
  const handle = rowStrip(item).author;

  return (
    <p id={id} className="it-byline">
      {handle === "" ? null : <Name text={handle} />}
      <SavedTime savedAt={item.savedAt} now={now} />
      {item.kind === "article" && item.articleWords !== null && (
        <span>{String(Math.ceil(item.articleWords / WORDS_PER_MINUTE))} min read</span>
      )}
      {item.digestTopic === null ? null : <Name text={item.digestTopic} />}
      {item.stars === null ? null : <span>{starsLabel(item.stars)}</span>}
    </p>
  );
}

export function KeptBar({ item }: Readonly<{ item: ListItem }>) {
  return <span className="it-share" style={keptBarStyle(item)} aria-hidden="true" />;
}

export function KeptStrip({ item, id }: Readonly<{ item: ListItem; id: string }>) {
  return (
    <p id={id} className="it-src">
      {item.status === "processing" ? (
        <>
          <Icon name="spin" className="ic ic-s proc-ic spin" />
          <span className="vh">{processingTitle(item)}</span>
        </>
      ) : null}
      {keyed(rowStrip(item).parts).map(({ key, text }) => (
        <span key={key}>{text}</span>
      ))}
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
