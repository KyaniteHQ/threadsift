import { useCallback, useEffect, useEffectEvent, useState } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { whenOnPage } from "../base/when-on-page.ts";
import { markSelector } from "./highlight-ids.ts";
import { keyOf } from "./highlight-target.ts";
import type { Reveal } from "./highlights-context.ts";
import { scrollAndFocus } from "./jump-to-comments.ts";
import { useArrival } from "./place-arrival.ts";
import type { Arrival } from "./place-arrival.ts";
import { FOLDED } from "./reading-place.ts";

const READER = ".reader-slot";

const NOTE = `${READER} :is(.nt-field, .rd-nt[tabindex])`;

function shownMark(id: number): HTMLElement | null {
  const mark = document.querySelector<HTMLElement>(markSelector(id));

  return mark?.closest(FOLDED) === null ? mark : null;
}

function whenInReader(selector: () => HTMLElement | null, then: (found: HTMLElement) => void) {
  const reader = document.querySelector(READER);

  return reader === null ? NOTHING : whenOnPage(reader, selector, then);
}

type Shown = Readonly<{ reveal: Reveal; arriving: boolean }>;

function usePlaceArrival(
  items: ReadonlyArray<Highlight>,
  noteShown: boolean,
  reveal: (highlight: Readonly<Highlight>) => void,
): void {
  const arrival = useArrival();

  const arrive = useEffectEvent(({ place, waiting, end }: Arrival): (() => void) => {
    if (place === null || !waiting()) return NOTHING;

    const reach = (selector: string) =>
      whenInReader(
        () => document.querySelector<HTMLElement>(selector),
        (target) => {
          if (!waiting()) return;

          end("reached");
          scrollAndFocus(target, "center");
        },
      );

    if (place.kind === "note") {
      if (noteShown) return reach(NOTE);

      end("absent");

      return NOTHING;
    }

    const highlight = items.find(({ id }) => id === place.id);

    if (highlight === undefined) end("absent");
    else if (highlight.status === "attached") reveal(highlight);
    else return reach(`.hl-entry[data-highlight="${String(highlight.id)}"]`);

    return NOTHING;
  });

  useEffect(() => arrive(arrival), [arrival]);
}

export function useReveal(items: ReadonlyArray<Highlight>, noteShown: boolean) {
  const { waiting, end } = useArrival();
  const [shown, setShown] = useState<Shown | null>(null);

  const showAs = useCallback((highlight: Readonly<Highlight>, arriving: boolean): void => {
    setShown({ reveal: { id: highlight.id, key: keyOf(highlight.target) }, arriving });
  }, []);

  const show = useCallback(
    (highlight: Readonly<Highlight>): void => {
      if (waiting()) end("cancelled");

      showAs(highlight, false);
    },
    [end, showAs, waiting],
  );

  usePlaceArrival(
    items,
    noteShown,
    useCallback(
      (highlight) => {
        showAs(highlight, true);
      },
      [showAs],
    ),
  );

  useEffect(() => {
    if (shown === null) return NOTHING;

    const { reveal, arriving } = shown;

    return whenInReader(
      () => shownMark(reveal.id),
      (mark) => {
        if (arriving) {
          if (!waiting()) return;

          end("reached");
        }

        scrollAndFocus(mark, "center");
      },
    );
  }, [end, shown, waiting]);

  return { reveal: shown?.reveal ?? null, show };
}
