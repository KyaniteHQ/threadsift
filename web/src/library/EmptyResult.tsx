import { isFiltered } from "../base/filters.ts";
import type { ListQuery } from "../base/filters.ts";
import { emptyViewText, wholeLibraryLabel } from "../store/reading-text.ts";
import { ViewLink } from "./ViewLinks.tsx";

export function EmptyResult({
  filters,
  clearAll,
  clearLabel,
  clearable,
}: Readonly<{
  filters: ListQuery;
  clearAll: () => void;
  clearLabel: string;
  clearable: boolean;
}>) {
  return (
    <div className="noresults">
      <h2>{emptyViewText(filters)}</h2>
      <div className="noresults-acts">
        {filters.view === "all" ? null : (
          <ViewLink className="btn" filters={filters} view="all">
            {wholeLibraryLabel(filters)}
          </ViewLink>
        )}
        {isFiltered(filters) ? (
          <button type="button" className="btn btn-quiet" disabled={!clearable} onClick={clearAll}>
            {clearLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
