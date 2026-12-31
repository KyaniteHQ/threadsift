import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { flushSync } from "react-dom";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { whenOnPage } from "../base/when-on-page.ts";
import { firstMarkOf } from "./highlight-ids.ts";
import { keyOf } from "./highlight-target.ts";
import type { Reveal } from "./highlights-context.ts";
import { useArrival } from "./place-arrival.ts";
import type { Arrival } from "./place-arrival.ts";
import { READER, scrollAndFocus } from "./scroll-into.ts";
import type { OpenBox } from "./use-highlight-box.ts";

const NOTE = `${READER} [data-note]`;

function shownMark(id: number): HTMLElement | null {
  const mark = firstMarkOf([id]);

  return mark?.closest("[data-folded]") === null ? mark : null;
}

function commentRow(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`${READER} [data-comment="${CSS.escape(id)}"]`);
}

function whenInReader(selector: () => HTMLElement | null, then: (found: HTMLElement) => void) {
  const reader = document.querySelector(READER);

  return reader === null ? NOTHING : whenOnPage(reader, selector, then);
}

function revealOf({ id, target }: Readonly<Highlight>): Reveal {
  return { id, key: keyOf(target) };
}

function markedAt(place: Arrival["place"], items: ReadonlyArray<Highlight>): Highlight | null {
  const highlight = place?.kind === "highlight" ? items.find(({ id }) => id === place.id) : null;

  return highlight?.status === "attached" ? highlight : null;
}

export function useReveal(items: ReadonlyArray<Highlight>, open: OpenBox | null) {
  const arrival = useArrival();
  const { end } = arrival;
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [arrived, setArrived] = useState<Arrival | null>(null);

  if (arrived !== arrival) {
    const marked = arrival.waiting() ? markedAt(arrival.place, items) : null;

    setArrived(arrival);
    if (marked !== null) setReveal(revealOf(marked));
  }

  const show = useCallback(
    (highlight: Readonly<Highlight>, entry: HTMLElement): void => {
      const { id, status } = highlight;

      end();

      if (status === "attached") {
        flushSync(() => {
          setReveal(revealOf(highlight));
        });
      }

      const mark = shownMark(id);

      if (mark !== null) scrollAndFocus(mark);
      open?.([id], mark ?? entry);
    },
    [end, open],
  );

  const showComment = useCallback(
    (key: string): void => {
      end();
      flushSync(() => {
        setReveal({ id: null, key });
      });

      const row = commentRow(key);

      if (row !== null) scrollAndFocus(row);
    },
    [end],
  );

  const arrive = useEffectEvent(({ place, waiting }: Arrival): (() => void) => {
    if (place === null || !waiting()) return NOTHING;

    const marked = markedAt(place, items);

    if (marked !== null) {
      return whenInReader(
        () => shownMark(marked.id),
        (mark) => {
          if (!waiting()) return;

          end();
          scrollAndFocus(mark);
        },
      );
    }

    const target = document.querySelector<HTMLElement>(
      place.kind === "note" ? NOTE : `${READER} [data-entry="${String(place.id)}"]`,
    );

    end();
    if (target !== null) scrollAndFocus(target);

    return NOTHING;
  });

  useEffect(() => arrive(arrival), [arrival]);

  return { reveal, show, showComment };
}
