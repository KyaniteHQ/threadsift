import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { SaveTarget } from "./api.ts";
import { useDemoMode } from "./database-context.ts";
import type { Choice, Filters } from "./filters.ts";
import { FilterPane } from "./Filters.tsx";
import { PasteBox } from "./PasteBox.tsx";
import type { PasteQueue, SaveOutcome } from "./use-paste.ts";
import type { Look } from "./use-root.ts";

function FilterSlot({
  counts,
  loading,
  filters,
  look,
  choose,
  clearChosen,
  hasRows,
}: Readonly<{
  counts: FilterCounts | null;
  loading: boolean;
  filters: Filters;
  look: Look;
  choose: (choice: Choice) => void;
  clearChosen: () => void;
  hasRows: boolean;
}>) {
  const bar = look.settings.layout === "grid";
  const collapsible = bar ? look.narrow : look.medium;

  if (loading) return <div className="filters-slot" data-loading aria-hidden="true" />;

  if (counts === null || counts.total === 0) return null;

  return (
    <div className="filters-slot">
      <FilterPane
        counts={counts}
        filters={filters}
        collapsible={collapsible}
        bar={bar}
        choose={choose}
        clearChosen={clearChosen}
        hasRows={hasRows}
      />
    </div>
  );
}

export function Sidebar({
  id,
  look,
  counts,
  loading,
  filters,
  choose,
  clearChosen,
  hasRows,
  save,
  focusOnMount,
  items,
  queue,
  open,
}: Readonly<{
  id: string;
  look: Look;
  counts: FilterCounts | null;
  loading: boolean;
  filters: Filters;
  choose: (choice: Choice) => void;
  clearChosen: () => void;
  hasRows: boolean;
  save: (target: SaveTarget) => Promise<SaveOutcome>;
  focusOnMount: boolean;
  items: readonly Item[];
  queue: PasteQueue;
  open: (id: number) => void;
}>) {
  const demo = useDemoMode();
  return (
    <div id={id} className="lib-side">
      {demo ? null : (
        <PasteBox save={save} focusOnMount={focusOnMount} items={items} queue={queue} open={open} />
      )}
      <FilterSlot
        counts={counts}
        loading={loading}
        filters={filters}
        look={look}
        choose={choose}
        clearChosen={clearChosen}
        hasRows={hasRows}
      />
    </div>
  );
}
