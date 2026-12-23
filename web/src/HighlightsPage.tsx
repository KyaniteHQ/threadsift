import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { HighlightsMain } from "./HighlightsMain.tsx";
import { PageFrame } from "./PageFrame.tsx";
import { useFilters } from "./use-filters.ts";
import { useHighlightsPage } from "./use-highlights-page.ts";
import type { Look } from "./use-root.ts";

export function HighlightsPage({ look }: Readonly<{ look: Look }>) {
  const filtering = useFilters();
  const page = useHighlightsPage(filtering.filters);

  return (
    <PageFrame title={HIGHLIGHTS_PAGE.title}>
      <HighlightsMain look={look} filtering={filtering} page={page} />
    </PageFrame>
  );
}
