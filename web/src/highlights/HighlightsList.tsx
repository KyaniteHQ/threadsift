import { isEmptyResult } from "../base/filters.ts";
import type { Filters } from "../base/filters.ts";
import { HIGHLIGHTS_PAGE } from "../base/highlights-page-text.ts";
import { CLEAR_ALL } from "../base/text.ts";
import { Notice } from "../frame/ListParts.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import { HighlightGroups } from "./HighlightGroups.tsx";
import { canLoadMore } from "./use-highlights-page.ts";
import type { Ready } from "./use-highlights-page.ts";

export interface ListedProps {
  readonly filters: Filters;
  readonly loadMore: () => boolean;
  readonly clearAll: () => void;
}

export function HighlightsList({
  state,
  entries,
  filters,
  loadMore,
  clearAll,
}: Readonly<ListedProps & { state: Ready; entries: Ready["entries"] }>) {
  const { length } = entries;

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
          <HighlightGroups entries={entries} />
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
