import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { coverTextOf } from "../../src/core/contract/cover-text.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { shownUrl } from "../../src/core/contract/link-place.ts";
import { ItemArt } from "./ItemArt.tsx";

const ROW = ".it[data-key]";

function rowIdOf(target: EventTarget | null): number | null {
  const row = target instanceof Element ? target.closest<HTMLElement>(ROW) : null;

  return row === null ? null : Number(row.dataset["key"]);
}

function useAttendedRow(pane: RefObject<HTMLElement | null>): number | null {
  const [id, setId] = useState<number | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;

    pane.current?.addEventListener(
      "pointerover",
      ({ target, pointerType }) => {
        if (pointerType === "mouse") setId(rowIdOf(target));
      },
      { signal },
    );
    pane.current?.addEventListener(
      "focusin",
      ({ target }) => {
        if (target instanceof Element && target.matches(":focus-visible")) setId(rowIdOf(target));
      },
      { signal },
    );

    return () => {
      stop.abort();
    };
  }, [pane]);

  return id;
}

export function WallPeek({
  items,
  resting,
  cardImages,
  pane,
}: Readonly<{
  items: ReadonlyArray<Item>;
  resting: Item | null;
  cardImages: boolean;
  pane: RefObject<HTMLElement | null>;
}>) {
  const attended = useAttendedRow(pane);
  const item = items.find(({ id }) => id === attended) ?? resting;

  return item === null ? null : (
    <div className="peek" data-topic={item.digestTopicColor ?? "none"} aria-hidden="true">
      {cardImages ? (
        <ItemArt
          key={item.id}
          source={item.source}
          image={item.image}
          cover={coverTextOf(item)}
          eager
        />
      ) : null}
      <strong dir="auto">{item.shownTitle ?? shownUrl(item.normalizedUrl)}</strong>
      {item.summary === null ? null : <p dir="auto">{item.summary}</p>}
    </div>
  );
}
