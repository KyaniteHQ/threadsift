import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult, isFiltered } from "./filters.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { HighlightsList } from "./HighlightsList.tsx";
import type { ListedProps } from "./HighlightsList.tsx";
import { Skeleton } from "./ListParts.tsx";
import { DEMO_TEXT } from "./text.ts";
import { useShownRows } from "./use-hidden.ts";
import type { PageState, Ready } from "./use-highlights-page.ts";

function Loading() {
  return <Skeleton label={HIGHLIGHTS_PAGE.loading} row="hp-it" title="hp-title" />;
}

const itemOf = ({ item }: Readonly<Ready["entries"][number]>) => [item.id];

function LoadedEntries({ state, ...listed }: Readonly<ListedProps & { state: Ready }>) {
  const entries = useShownRows(state.entries, itemOf);
  const allHidden = state.entries.length > 0 && isEmptyResult(entries.length, state.next);

  return state.counts.total === 0 || (allHidden && !isFiltered(listed.filters)) ? (
    <EmptyState
      heading={HIGHLIGHTS_PAGE.emptyHeading}
      demoLine={DEMO_TEXT.highlights}
      line={HIGHLIGHTS_PAGE.emptyLine}
      link="library"
    />
  ) : (
    <HighlightsList state={state} entries={entries} {...listed} />
  );
}

export function HighlightsBody({ state, ...listed }: Readonly<ListedProps & { state: PageState }>) {
  if (state.status === "failed") return null;

  return state.status === "loading" ? <Loading /> : <LoadedEntries state={state} {...listed} />;
}
