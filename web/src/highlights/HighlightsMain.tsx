import { useCallback, useRef } from "react";
import type { ComponentProps } from "react";

import { highlightsHeadText } from "../frame/head-label.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { useHidden } from "../store/use-hidden.ts";
import { countsWithout } from "./highlight-counts.ts";
import { HighlightsBody } from "./HighlightsBody.tsx";
import { HighlightsTools } from "./HighlightsTools.tsx";

interface HighlightsMainProps extends Pick<
  ComponentProps<typeof HighlightsTools>,
  "look" | "filtering" | "state"
> {
  readonly loadMore: () => boolean;
}

export function HighlightsMain({ look, filtering, state, loadMore }: HighlightsMainProps) {
  const field = useRef<HTMLInputElement>(null);
  const { filters, clear } = filtering;
  const hidden = useHidden();

  const clearAll = useCallback(() => {
    clear();
    field.current?.focus();
  }, [clear]);

  return (
    <main className="pg-col" aria-busy={state.status === "loading"}>
      <HighlightsTools state={state} look={look} field={field} filtering={filtering} />
      <HighlightsBody state={state} filters={filters} loadMore={loadMore} clearAll={clearAll} />
      <SettledAnnouncement
        text={
          state.status === "ready" && state.query === filters
            ? highlightsHeadText(countsWithout(state, hidden), state.query)
            : null
        }
      />
    </main>
  );
}
