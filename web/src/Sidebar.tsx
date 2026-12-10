import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { SaveTarget } from "./api.ts";
import { OwnerOnly } from "./database-context.ts";
import type { Choice, Filters } from "./filters.ts";
import { FilterPane } from "./Filters.tsx";
import { PasteBox } from "./PasteBox.tsx";
import type { PasteQueue, SaveOutcome } from "./use-paste.ts";
import type { Look } from "./use-root.ts";

function FilterSlot({
  counts,
  loading,
  filters,
  searching,
  look,
  choose,
  clearChosen,
  hasRows,
}: Readonly<{
  counts: FilterCounts | null;
  loading: boolean;
  filters: Filters;
  searching: boolean;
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
        searching={searching}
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
  searching,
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
  searching: boolean;
  choose: (choice: Choice) => void;
  clearChosen: () => void;
  hasRows: boolean;
  save: (target: SaveTarget) => Promise<SaveOutcome>;
  focusOnMount: boolean;
  items: ReadonlyArray<Item>;
  queue: PasteQueue;
  open: (id: number) => void;
}>) {
  return (
    <div id={id} className="lib-side">
      <OwnerOnly>
        <PasteBox save={save} focusOnMount={focusOnMount} items={items} queue={queue} open={open} />
      </OwnerOnly>
      <FilterSlot
        counts={counts}
        loading={loading}
        filters={filters}
        searching={searching}
        look={look}
        choose={choose}
        clearChosen={clearChosen}
        hasRows={hasRows}
      />
    </div>
  );
}
