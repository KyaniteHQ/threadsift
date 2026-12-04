import type { Item } from "../../src/core/contract/item-wire.ts";
import { Icon } from "./Icon.tsx";
import { bylineHandle, keptBarStyle, stripParts } from "./kept-strip.ts";
import { keyed } from "./keyed.ts";
import { SavedTime } from "./SavedTime.tsx";
import { processingTitle, starsLabel } from "./text.ts";

const UNBROKEN = /^\S+$/u;

function Name({ text }: Readonly<{ text: string }>) {
  return (
    <span className={UNBROKEN.test(text) ? "it-name" : undefined}>
      <bdi dir="auto">{text}</bdi>
    </span>
  );
}

export function Byline({ item, now, id }: Readonly<{ item: Item; now: number; id: string }>) {
  const handle = bylineHandle(item);

  return (
    <p id={id} className="it-byline">
      {handle === "" ? null : <Name text={handle} />}
      <SavedTime savedAt={item.savedAt} now={now} />
      {item.digestTopic === null ? null : <Name text={item.digestTopic} />}
      {item.stars === null ? null : <span>{starsLabel(item.stars)}</span>}
    </p>
  );
}

export function KeptBar({ item }: Readonly<{ item: Item }>) {
  return <span className="it-share" style={keptBarStyle(item)} aria-hidden="true" />;
}

export function KeptStrip({ item, id }: Readonly<{ item: Item; id: string }>) {
  return (
    <p id={id} className="it-src">
      {item.status === "processing" ? (
        <>
          <Icon name="spin" className="ic ic-s proc-ic spin" />
          <span className="vh">{processingTitle(item)}</span>
        </>
      ) : null}
      {keyed(stripParts(item)).map(({ key, text }) => (
        <span key={key}>{text}</span>
      ))}
    </p>
  );
}
