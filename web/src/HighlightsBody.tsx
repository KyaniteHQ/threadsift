import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { Ghosts } from "./Ghosts.tsx";
import { HighlightGroups } from "./HighlightGroups.tsx";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { Notice } from "./ListParts.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { CLEAR_ALL, DEMO_TEXT } from "./text.ts";
import { canLoadMore } from "./use-highlights-page.ts";
import type { PageState, Ready } from "./use-highlights-page.ts";
import { useLoadMoreFocus } from "./use-load-more-focus.ts";

interface ListedProps {
  readonly filters: Filters;
  readonly loadMore: () => boolean;
  readonly clearAll: () => void;
}

function Listed({ state, filters, loadMore, clearAll }: Readonly<ListedProps & { state: Ready }>) {
  const { length } = state.entries;

  const { list, more } = useLoadMoreFocus(loadMore, {
    count: length,
    more: state.more,
    row: ".hp-entry",
    link: ".hp-open",
  });

  return (
    <>
      {isEmptyResult(length, state.next) ? (
        <Notice text={HIGHLIGHTS_PAGE.noResults} action={clearAll} label={CLEAR_ALL} />
      ) : (
        <ol ref={list} role="list" className="hp-list">
          <HighlightGroups entries={state.entries} />
        </ol>
      )}
      {state.next === null ? null : (
        <LoadMore
          more={state.more}
          failedText={HIGHLIGHTS_PAGE.loadMoreFailed}
          disabled={!canLoadMore(state, filters)}
          loadMore={more}
        />
      )}
    </>
  );
}

export function HighlightsBody({
  state,
  ...listed
}: Readonly<ListedProps & { state: Exclude<PageState, { status: "failed" }> }>) {
  if (state.status === "loading") return <Ghosts label={HIGHLIGHTS_PAGE.loading} />;

  return state.counts.total === 0 ? (
    <EmptyState
      heading={HIGHLIGHTS_PAGE.emptyHeading}
      demoLine={DEMO_TEXT.highlights}
      line={HIGHLIGHTS_PAGE.emptyLine}
      link="library"
    />
  ) : (
    <Listed state={state} {...listed} />
  );
}
