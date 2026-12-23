import { useCallback, useRef } from "react";

import { highlightsHeadText } from "./head-label.ts";
import { HighlightsBody } from "./HighlightsBody.tsx";
import { HighlightsTools } from "./HighlightsTools.tsx";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { tagHue } from "./tag-hue.ts";
import type { useFilters } from "./use-filters.ts";
import type { PageState } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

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
    <main
      className="pg-col"
      aria-busy={state.status === "loading"}
      data-topic={filters.topic === null ? "none" : tagHue(filters.topic)}
    >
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
