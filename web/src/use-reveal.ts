import { useCallback, useLayoutEffect, useState } from "react";

import type { Highlight } from "../../src/core/contract/highlight-contract.ts";
import { markSelector } from "./highlight-ids.ts";
import { keyOf } from "./highlight-target.ts";
import type { Reveal } from "./highlights-context.ts";
import { scrollAndFocus } from "./jump-to-comments.ts";
import { useHighlightArrival } from "./place-arrival.ts";

export function useReveal(items: ReadonlyArray<Highlight>) {
  const [reveal, setReveal] = useState<Reveal | null>(null);

  const show = useCallback((highlight: Readonly<Highlight>): void => {
    setReveal({ id: highlight.id, key: keyOf(highlight.target) });
  }, []);

  useHighlightArrival(items, show);

  useLayoutEffect(() => {
    if (reveal === null) return;

    const mark = document.querySelector<HTMLElement>(markSelector(reveal.id));

    if (mark !== null) scrollAndFocus(mark, "center");
  }, [reveal]);

  return { reveal, show };
}
