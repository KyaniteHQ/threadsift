import { useCallback, useRef, useState } from "react";

import type { useFilters } from "./filters.ts";
import { highlightsHeadText } from "./head-label.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { HighlightsBody } from "./HighlightsBody.tsx";
import { HighlightsTools } from "./HighlightsTools.tsx";
import { RetryNotice } from "./RetryRegions.tsx";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { useEntryKeys } from "./use-highlights-focus.ts";
import type { useHighlightsPage } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

function focusFirstEntry(): void {
  document.querySelector<HTMLElement>(".hp-open")?.focus();
}

interface HighlightsMainProps {
  readonly look: Look;
  readonly filtering: Readonly<ReturnType<typeof useFilters>>;
  readonly page: Readonly<ReturnType<typeof useHighlightsPage>>;
}

export function HighlightsMain({ look, filtering, page }: HighlightsMainProps) {
  const { state, retry, loadMore } = page;
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [now] = useState(Date.now);
  const { filters, clear } = filtering;
  useEntryKeys(list);

  const retryLoad = useCallback(() => {
    void retry();
  }, [retry]);

  const clearAll = useCallback(() => {
    clear();
    field.current?.focus();
  }, [clear]);

  const head = state.status === "ready" ? highlightsHeadText(state.counts, state.query) : "";

  return (
    <main className="pg-col hp-col" aria-busy={state.status === "loading"}>
      <HighlightsTools
        state={state}
        look={look}
        field={field}
        filtering={filtering}
        leave={focusFirstEntry}
      />
      <RetryNotice
        failed={state.status === "failed"}
        text={HIGHLIGHTS_PAGE.loadFailed}
        action={retryLoad}
      />
      <HighlightsBody
        state={state}
        head={head}
        filters={filters}
        now={now}
        loadMore={loadMore}
        clearAll={clearAll}
        list={list}
      />
      <SettledAnnouncement
        text={state.status === "ready" && state.query === filters ? head : null}
      />
    </main>
  );
}
