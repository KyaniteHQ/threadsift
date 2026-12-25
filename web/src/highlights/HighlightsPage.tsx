import { useCallback } from "react";

import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { PageFrame } from "../frame/PageFrame.tsx";
import { PageNotLoaded } from "../frame/Unreachable.tsx";
import type { Look } from "../look/look.ts";
import { useFilters } from "../store/use-filters.ts";
import { HighlightsMain } from "./HighlightsMain.tsx";
import { useHighlightsPage } from "./use-highlights-page.ts";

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
