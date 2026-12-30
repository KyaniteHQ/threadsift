import { useEffect } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useArrival } from "./place-arrival.ts";

const SCROLL_KEYS: ReadonlySet<string> = new Set([
  " ",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

function watchOwnerScroll(slot: HTMLElement, signal: AbortSignal, scrolled: () => void): void {
  let armed = false;
  const arm = (): void => {
    armed = true;
  };

  slot.addEventListener("wheel", arm, { passive: true, signal });
  slot.addEventListener("touchmove", arm, { passive: true, signal });
  slot.addEventListener(
    "keydown",
    (event) => {
      if (SCROLL_KEYS.has(event.key)) arm();
    },
    { signal },
  );
  slot.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target === slot) arm();
    },
    { signal },
  );
  slot.addEventListener(
    "scroll",
    () => {
      if (armed) scrolled();
    },
    { passive: true, signal },
  );
}

export function useArrivalCancel(slot: RefObject<HTMLElement | null>): void {
  const arrival = useArrival();

  useEffect(() => {
    const element = slot.current;

    if (element === null || !arrival.waiting()) return NOTHING;

    const watch = new AbortController();

    watchOwnerScroll(element, watch.signal, () => {
      arrival.end();
      watch.abort();
    });

    return () => {
      watch.abort();
    };
  }, [arrival, slot]);
}
