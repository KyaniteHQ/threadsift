import { useCallback, useId } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { ReadState, Source } from "../../src/core/contract/item-contract.ts";
import { filled } from "./filled.ts";
import { NamedSelect, RowGroup, Segments, withAll } from "./FilterGroups.tsx";
import type { SegmentsKind } from "./FilterGroups.tsx";
import { chosenCount } from "./filters.ts";
import type { Choice, Filters } from "./filters.ts";
import { Icon } from "./Icon.tsx";
import {
  ALL_NAMED,
  CLEAR_FILTERS,
  FILTERS_BUTTON,
  FILTERS_BUTTON_ACTIVE,
  FILTER_GROUPS,
  READ_LABELS,
  SOURCE_LABELS,
} from "./text.ts";
import { useToggle } from "./use-toggle.ts";

type Choose = (choice: Choice) => void;

type PanelCounts = Pick<FilterCounts, "sources" | "topics" | "tags"> &
  Partial<Pick<FilterCounts, "reads">>;

const sourceChoice = (value: Source | null): Choice => ({ facet: "source", value });
const readChoice = (value: ReadState | null): Choice => ({ facet: "read", value });

function FacetSegments<Key extends string>({
  facet,
  kind,
  counts,
  labels,
  chosen,
  choice,
  choose,
}: Readonly<{
  facet: "source" | "read";
  kind: SegmentsKind;
  counts: ReadonlyArray<{ readonly key: Key; readonly count: number }>;
  labels: Readonly<Record<Key, string>>;
  chosen: Key | null;
  choice: (value: Key | null) => Choice;
  choose: Choose;
}>) {
  const pick = useCallback(
    (value: Key | null) => {
      choose(choice(value));
    },
    [choice, choose],
  );

  return (
    <Segments
      name={FILTER_GROUPS[facet]}
      kind={kind}
      chosen={chosen}
      segments={withAll(
        counts.map(({ key, count }) => ({ key, label: labels[key], count })),
        ALL_NAMED[facet],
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

function ReadFacet({
  counts,
  chosen,
  bar,
  choose,
}: Readonly<{
  counts: PanelCounts["reads"];
  chosen: ReadState | null;
  bar: boolean;
  choose: Choose;
}>) {
  if (counts === undefined) return null;

  return (
    <FacetSegments
      facet="read"
      kind={bar ? "chips" : "segments"}
      counts={counts}
      labels={READ_LABELS}
      chosen={chosen}
      choice={readChoice}
      choose={choose}
    />
  );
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
      <ReadFacet counts={counts.reads} chosen={filters.read} bar={bar} choose={choose} />
      <FacetSegments
        facet="source"
        kind={bar ? "chips" : "rows"}
        counts={counts.sources}
        labels={SOURCE_LABELS}
        chosen={filters.source}
        choice={sourceChoice}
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
