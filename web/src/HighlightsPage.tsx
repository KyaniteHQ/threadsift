import { useCallback } from "react";

import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { HighlightsMain } from "./HighlightsMain.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { PageNotLoaded } from "./Unreachable.tsx";
import { useFilters } from "./use-filters.ts";
import { useHighlightsPage } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

export function HighlightsPage({ look }: Readonly<{ look: Look }>) {
  const filtering = useFilters();
  const { state, retry, loadMore } = useHighlightsPage(filtering.filters);

  const retryLoad = useCallback(() => {
    void retry();
  }, [retry]);

  if (state.status === "failed") return <PageNotLoaded retry={retryLoad} />;

  return (
    <PageFrame title={HIGHLIGHTS_PAGE.title}>
      <HighlightsMain look={look} filtering={filtering} state={state} loadMore={loadMore} />
    </PageFrame>
  );
}
