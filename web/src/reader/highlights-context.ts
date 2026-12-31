import { createContext, use, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { provided } from "../base/provided.ts";
import type { MarkSpan } from "./highlight-marks.ts";
import { NO_INDEX, NO_SPANS, indexSpans } from "./highlight-target.ts";
import type { SpanIndex } from "./highlight-target.ts";

export interface Reveal {
  readonly id: number | null;
  readonly key: string;
}

export interface HighlightsApi {
  readonly items: ReadonlyArray<Highlight>;
  readonly spans: SpanIndex;
  readonly reveal: Reveal | null;
  readonly show: (highlight: Readonly<Highlight>, entry: HTMLElement) => void;
  readonly showComment: (id: string) => void;
}

export const HighlightsContext = createContext<HighlightsApi | null>(null);

export function useHighlights(): HighlightsApi {
  return provided(use(HighlightsContext), "useHighlights");
}

export function useSpanIndex(items: ReadonlyArray<Highlight>): SpanIndex {
  const [state, setState] = useState(() => ({ items, index: indexSpans(items, NO_INDEX) }));

  if (state.items !== items) setState({ items, index: indexSpans(items, state.index) });

  return state.index;
}

export function useSpans(key: string): ReadonlyArray<MarkSpan> {
  return useHighlights().spans.get(key) ?? NO_SPANS;
}

export function useOpenOnReveal(
  matches: (reveal: Readonly<Reveal>) => boolean,
  initially = false,
): readonly [boolean, Dispatch<SetStateAction<boolean>>] {
  const { reveal } = useHighlights();
  const [open, setOpen] = useState(() => initially || (reveal !== null && matches(reveal)));
  const [seen, setSeen] = useState(reveal);

  if (reveal !== seen) {
    setSeen(reveal);

    if (reveal !== null && matches(reveal) && !open) setOpen(true);
  }

  return [open, setOpen];
}
