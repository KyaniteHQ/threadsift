import { useCallback, useId } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Source } from "../../src/core/contract/item-contract.ts";
import { filled } from "./filled.ts";
import { NamedSelect, RowGroup, Segments, withAll } from "./FilterGroups.tsx";
import type { SegmentsKind } from "./FilterGroups.tsx";
import { chosenCount } from "./filters.ts";
import type { Choice, Filters } from "./filters.ts";
import { Icon } from "./Icon.tsx";
import { hasLogo } from "./SourceLogo.tsx";
import {
  ALL_SOURCES,
  CLEAR_FILTERS,
  FILTERS_BUTTON,
  FILTERS_BUTTON_ACTIVE,
  FILTER_GROUPS,
  SOURCE_LABELS,
} from "./text.ts";
import { useToggle } from "./use-toggle.ts";

type Choose = (choice: Choice) => void;

type PanelCounts = Pick<FilterCounts, "sources" | "topics" | "tags">;

const sourceChoice = (value: Source | null): Choice => ({ facet: "source", value });

function SourceFacet({
  kind,
  counts,
  chosen,
  choose,
}: Readonly<{
  kind: SegmentsKind;
  counts: PanelCounts["sources"];
  chosen: Source | null;
  choose: Choose;
}>) {
  const pick = useCallback(
    (value: Source | null) => {
      choose(sourceChoice(value));
    },
    [choose],
  );

  return (
    <Segments
      name={FILTER_GROUPS.source}
      kind={kind}
      chosen={chosen}
      segments={withAll(
        counts.map(({ key, count }) => ({
          key,
          label: SOURCE_LABELS[key],
          count,
          logo: kind === "chips" && hasLogo(key) ? key : undefined,
        })),
        ALL_SOURCES,
      )}
      pick={pick}
    />
  );
}

interface NamedRowsProps {
  readonly facet: "topic" | "tag";
  readonly bar: boolean;
  readonly counts: PanelCounts;
  readonly filters: Filters;
  readonly searching: boolean;
  readonly choose: Choose;
}

function NamedRows({ facet, bar, counts, filters, searching, choose }: Readonly<NamedRowsProps>) {
  const pick = useCallback(
    (value: string | null) => {
      choose({ facet, value });
    },
    [choose, facet],
  );

  const rows = facet === "topic" ? counts.topics : counts.tags;

  return bar ? (
    <NamedSelect
      facet={facet}
      rows={rows}
      chosen={filters[facet]}
      searching={searching}
      pick={pick}
    />
  ) : (
    <RowGroup
      facet={facet}
      rows={rows}
      chosen={filters[facet]}
      searching={searching}
      startsOpen={facet === "topic"}
      pick={pick}
    />
  );
}

function NamedFacets(props: Readonly<Omit<NamedRowsProps, "facet">>) {
  return (
    <>
      <NamedRows facet="topic" {...props} />
      <NamedRows facet="tag" {...props} />
    </>
  );
}

function ClearFilters({
  filters,
  hasRows,
  clearChosen,
}: Readonly<{ filters: Filters; hasRows: boolean; clearChosen: () => void }>) {
  return hasRows && chosenCount(filters) > 0 ? (
    <button type="button" className="fl-link" onClick={clearChosen}>
      {CLEAR_FILTERS}
    </button>
  ) : null;
}

function Panel({
  counts,
  filters,
  searching,
  choose,
  clearChosen,
  hasRows,
  bar,
  id,
}: Readonly<{
  counts: PanelCounts;
  filters: Filters;
  searching: boolean;
  choose: Choose;
  clearChosen: () => void;
  hasRows: boolean;
  bar: boolean;
  id: string;
}>) {
  return (
    <div id={id} className="fl-panel">
      <SourceFacet
        kind={bar ? "chips" : "rows"}
        counts={counts.sources}
        chosen={filters.source}
        choose={choose}
      />
      <NamedFacets
        bar={bar}
        counts={counts}
        filters={filters}
        searching={searching}
        choose={choose}
      />
      <ClearFilters filters={filters} hasRows={hasRows} clearChosen={clearChosen} />
    </div>
  );
}

function FilterToggle({
  expanded,
  panelId,
  chosen,
  toggle,
}: Readonly<{ expanded: boolean; panelId: string; chosen: number; toggle: () => void }>) {
  return (
    <button
      type="button"
      className="btn fl-toggle"
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={toggle}
    >
      <Icon name="filters" className="ic ic-s" />
      {chosen === 0 ? FILTERS_BUTTON : filled(FILTERS_BUTTON_ACTIVE, { count: String(chosen) })}
    </button>
  );
}

export function FilterPane({
  counts,
  filters,
  searching,
  collapsible,
  bar,
  choose,
  clearChosen,
  hasRows,
}: Readonly<{
  counts: PanelCounts;
  filters: Filters;
  searching: boolean;
  collapsible: boolean;
  bar: boolean;
  choose: Choose;
  clearChosen: () => void;
  hasRows: boolean;
}>) {
  const [expanded, toggle] = useToggle(false);
  const panelId = useId();
  const chosen = chosenCount(filters);

  return (
    <div className={bar ? "fl fl-bar" : "fl fl-rail"}>
      {collapsible ? (
        <FilterToggle expanded={expanded} panelId={panelId} chosen={chosen} toggle={toggle} />
      ) : null}
      {collapsible && !expanded ? null : (
        <Panel
          counts={counts}
          filters={filters}
          searching={searching}
          choose={choose}
          clearChosen={clearChosen}
          hasRows={hasRows}
          bar={bar}
          id={panelId}
        />
      )}
    </div>
  );
}
