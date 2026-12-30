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

export function useArrivalCancel(slot: RefObject<HTMLElement | null>): void {
  const arrival = useArrival();

  useEffect(() => {
    const element = slot.current;

    if (element === null || !arrival.waiting()) return NOTHING;

    const watch = new AbortController();
    const { signal } = watch;

    const cancel = (): void => {
      arrival.end();
      watch.abort();
    };

    element.addEventListener("wheel", cancel, { passive: true, signal });
    element.addEventListener("touchmove", cancel, { passive: true, signal });
    element.addEventListener(
      "keydown",
      ({ key }) => {
        if (SCROLL_KEYS.has(key)) cancel();
      },
      { signal },
    );
    element.addEventListener(
      "pointerdown",
      ({ target }) => {
        if (target === element) cancel();
      },
      { signal },
    );

    return () => {
      watch.abort();
    };
  }, [arrival, slot]);
}
