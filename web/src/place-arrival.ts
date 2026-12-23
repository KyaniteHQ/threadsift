import { createContext, use, useEffect, useEffectEvent, useState } from "react";
import type { RefObject } from "react";

import type { Highlight } from "../../src/core/contract/highlight-contract.ts";
import { placeAt } from "./address.ts";
import { scrollAndFocus } from "./jump-to-comments.ts";
import { useRoute } from "./navigate-context.ts";
import type { Place } from "./place.ts";
import { provided } from "./provided.ts";

interface Arrivals {
  readonly take: (kind: Place["kind"]) => Place | null;
  readonly pending: () => boolean;
}

export const ArrivalsContext = createContext<Arrivals | null>(null);

function newArrivals(address: () => string): Arrivals {
  const taken = new Set<string>();
  const waiting = () => (taken.has(address()) ? null : placeAt(address()));

  return {
    take: (kind) => {
      const place = waiting();

      if (place?.kind !== kind) return null;

      taken.add(address());

      return place;
    },
    pending: () => waiting() !== null,
  };
}

export function useNewArrivals(): Arrivals {
  const { now } = useRoute();

  return useState(() => newArrivals(() => now().address))[0];
}

export function useArrivals(): Arrivals {
  return provided(use(ArrivalsContext), "useArrivals");
}

export function useHighlightArrival(
  items: ReadonlyArray<Highlight>,
  show: (highlight: Readonly<Highlight>) => void,
): void {
  const { take } = useArrivals();

  const arrive = useEffectEvent(() => {
    const place = take("highlight");
    const highlight = place?.kind === "highlight" ? items.find(({ id }) => id === place.id) : null;

    if (highlight === null || highlight === undefined) return;

    if (highlight.status === "attached") {
      show(highlight);

      return;
    }

    const entry = document.querySelector<HTMLElement>(
      `.hl-entry[data-highlight="${highlight.id}"]`,
    );

    if (entry !== null) scrollAndFocus(entry, "center");
  });

  useEffect(() => {
    arrive();
  }, []);
}

export function useNoteArrival(field: RefObject<HTMLElement | null>): void {
  const { take } = useArrivals();

  const arrive = useEffectEvent(() => {
    if (take("note") !== null && field.current !== null) {
      scrollAndFocus(field.current, "center");
    }
  });

  useEffect(() => {
    arrive();
  }, []);
}
