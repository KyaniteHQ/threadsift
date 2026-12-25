import { useCallback, useRef } from "react";

import { highlightsHeadText } from "../frame/head-label.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import type { Look } from "../look/look.ts";
import type { useFilters } from "../store/use-filters.ts";
import { HighlightsBody } from "./HighlightsBody.tsx";
import { HighlightsTools } from "./HighlightsTools.tsx";
import type { PageState } from "./use-highlights-page.ts";

interface HighlightsMainProps {
  readonly look: Look;
  readonly filtering: Readonly<ReturnType<typeof useFilters>>;
  readonly state: Exclude<PageState, { status: "failed" }>;
  readonly loadMore: () => boolean;
}

export function HighlightsMain({ look, filtering, state, loadMore }: HighlightsMainProps) {
  const field = useRef<HTMLInputElement>(null);
  const { filters, clear } = filtering;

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
            ? highlightsHeadText(state.counts, state.query)
            : null
        }
      />
    </main>
  );
}
