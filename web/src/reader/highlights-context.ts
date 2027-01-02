import { createContext, use, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { ExactQuote } from "../../../src/core/contract/exact-quotes.ts";
import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { provided } from "../base/provided.ts";
import type { MarkSpan } from "./highlight-marks.ts";
import { NO_INDEX, NO_SPANS, indexSpans } from "./highlight-target.ts";
import type { SpanIndex } from "./highlight-target.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

export interface RemovePanel {
  readonly kind: "remove";
  readonly key: string;
  readonly ids: ReadonlyArray<number>;
  readonly anchor: HTMLElement;
  readonly viaKeyboard: boolean;
  readonly noteChanged?: number;
}

export interface NotePanel {
  readonly kind: "note";
  readonly highlight: Highlight;
  readonly at: Range | HTMLElement;
}

export type BoxPanel =
  | { readonly kind: "keep"; readonly key: string; readonly draft: KeepDraft }
  | RemovePanel;

export type Panel = BoxPanel | NotePanel;

export type Removal = "removed" | "changed" | "failed";

export interface Reveal {
  readonly id: number;
  readonly key: string;
}

export interface Failure {
  readonly text: string;
  readonly reloads: boolean;
}

export interface HighlightsApi {
  readonly items: ReadonlyArray<Highlight>;
  readonly spans: SpanIndex;
  readonly quoteLanguage: (highlight: Readonly<Highlight>) => string;
  readonly exactQuote: ExactQuote;
  readonly failure: Failure | null;
  readonly reveal: Reveal | null;
  readonly keep: (draft: Readonly<KeepDraft>, withNote: boolean) => Promise<void>;
  readonly remove: (
    highlight: Readonly<Highlight>,
    panel: Readonly<RemovePanel>,
  ) => Promise<Removal>;
  readonly open: (panel: Readonly<RemovePanel | NotePanel>) => void;
  readonly dismiss: () => void;
  readonly show: (highlight: Readonly<Highlight>) => void;
}

export const HighlightsContext = createContext<HighlightsApi | null>(null);

export const PanelContext = createContext<BoxPanel | null>(null);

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
