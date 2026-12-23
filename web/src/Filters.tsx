import { useCallback, useId, useMemo } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Source } from "../../src/core/contract/item-contract.ts";
import { filled } from "./filled.ts";
import { ChoiceGroup, NamedSelect, TopicGroup } from "./FilterGroups.tsx";
import { chosenCount } from "./filters.ts";
import type { Choice, Filters } from "./filters.ts";
import { Icon } from "./Icon.tsx";
import { hasLogo } from "./SourceLogo.tsx";
import {
  ANY_SOURCE,
  CLEAR_FILTERS,
  FILTERS_BUTTON,
  FILTERS_BUTTON_ACTIVE,
  SOURCE_LABELS,
} from "./text.ts";
import { TopicPageLink } from "./TopicLink.tsx";
import { useToggle } from "./use-toggle.ts";

type PanelCounts = Pick<FilterCounts, "sources" | "topics" | "tags">;

export interface Filtering {
  readonly counts: PanelCounts;
  readonly filters: Filters;
  readonly searching: boolean;
  readonly choose: (choice: Choice) => void;
  readonly clearChosen: () => void;
  readonly hasRows: boolean;
}

export type TopicControl = "choices" | "select" | "none";

function SourceFacet({
  counts,
  filters,
  choose,
}: Readonly<Pick<Filtering, "counts" | "filters" | "choose">>) {
  const pick = useCallback(
    (value: Source | null) => {
      choose({ facet: "source", value });
    },
    [choose],
  );

  const choices = useMemo(
    () => [
      { key: null, label: ANY_SOURCE, count: 1 },
      ...counts.sources.map(({ key, count }) => ({
        key,
        label: SOURCE_LABELS[key],
        logo: hasLogo(key) ? key : undefined,
        count,
      })),
    ],
    [counts.sources],
  );

  return <ChoiceGroup facet="source" choices={choices} chosen={filters.source} pick={pick} />;
}

function TopicFacet({
  topics,
  counts,
  filters,
  searching,
  choose,
}: Readonly<Filtering & { topics: Exclude<TopicControl, "none"> }>) {
  const pick = useCallback(
    (value: string | null) => {
      choose({ facet: "topic", value });
    },
    [choose],
  );
  const named = { rows: counts.topics, chosen: filters.topic, searching, pick };

  return (
    <>
      {topics === "select" ? <NamedSelect facet="topic" {...named} /> : <TopicGroup {...named} />}
      {filters.topic === null ? null : <TopicPageLink topicKey={filters.topic} />}
    </>
  );
}

function TagFacet({ counts, filters, searching, choose }: Filtering) {
  const pick = useCallback(
    (value: string | null) => {
      choose({ facet: "tag", value });
    },
    [choose],
  );

  return (
    <NamedSelect
      facet="tag"
      rows={counts.tags}
      chosen={filters.tag}
      searching={searching}
      pick={pick}
    />
  );
}

function ClearFilters({ filtering }: Readonly<{ filtering: Filtering }>) {
  return filtering.hasRows && chosenCount(filtering.filters) > 0 ? (
    <button type="button" className="btn btn-quiet" onClick={filtering.clearChosen}>
      {CLEAR_FILTERS}
    </button>
  ) : null;
}

export function FilterPanel({
  topics,
  id,
  filtering,
}: Readonly<{ topics: TopicControl; id?: string; filtering: Filtering }>) {
  return (
    <div id={id} className="fl">
      <SourceFacet {...filtering} />
      {topics === "none" ? null : <TopicFacet topics={topics} {...filtering} />}
      <TagFacet {...filtering} />
      <ClearFilters filtering={filtering} />
    </div>
  );
}

export function FoldedFilters({ filtering }: Readonly<{ filtering: Filtering }>) {
  const [expanded, toggle] = useToggle(false);
  const panelId = useId();
  const chosen = chosenCount(filtering.filters);

  return (
    <>
      <button
        type="button"
        className="btn"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={toggle}
      >
        <Icon name="filters" className="ic ic-s" />
        {chosen === 0 ? FILTERS_BUTTON : filled(FILTERS_BUTTON_ACTIVE, { count: String(chosen) })}
      </button>
      {expanded ? <FilterPanel id={panelId} topics="select" filtering={filtering} /> : null}
    </>
  );
}
