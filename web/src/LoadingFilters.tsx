import { SOURCES } from "../../src/core/contract/item-contract.ts";
import { SourceFacet } from "./Filters.tsx";
import type { Filtering } from "./Filters.tsx";

const TOPICS = [0, 1, 2, 3, 4] as const;

const COUNTS = { sources: SOURCES.map((key) => ({ key, count: 1 })), topics: [], tags: [] };

export function LoadingFilters({
  dialog,
  filters,
  choose,
}: Readonly<Pick<Filtering, "filters" | "choose"> & { dialog: boolean }>) {
  return dialog ? null : (
    <div className="rail">
      <div className="fl">
        <SourceFacet counts={COUNTS} filters={filters} choose={choose} />
        <div className="fl-group fl-bones bones" aria-hidden="true">
          {TOPICS.map((at) => (
            <i key={at} />
          ))}
        </div>
      </div>
    </div>
  );
}
