import { useCallback, useMemo } from "react";

import type { FilterCounts } from "../../src/core/contract/filter-counts-contract.ts";
import type { Source } from "../../src/core/contract/item-contract.ts";
import { ChoiceGroup, TagSelect, TopicGroup } from "./FilterGroups.tsx";
import { chosenCount } from "./filters.ts";
import type { Choice, Filters } from "./filters.ts";
import { LoadingFilters } from "./LoadingFilters.tsx";
import { hasLogo } from "./SourceLogo.tsx";
import { ANY_SOURCE, CLEAR_FILTERS, SOURCE_LABELS } from "./text.ts";
import { TopicPageLink } from "./TopicLink.tsx";

type PanelCounts = Pick<FilterCounts, "sources" | "topics" | "tags">;

export interface Filtering {
  readonly counts: PanelCounts;
  readonly filters: Filters;
  readonly searching: boolean;
  readonly choose: (choice: Choice) => void;
  readonly clearChosen: () => void;
  readonly hasRows: boolean;
  readonly loading: boolean;
}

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

function TopicFacet({ counts, filters, searching, choose }: Filtering) {
  const pick = useCallback(
    (value: string | null) => {
      choose({ facet: "topic", value });
    },
    [choose],
  );

  return (
    <>
      <TopicGroup rows={counts.topics} chosen={filters.topic} searching={searching} pick={pick} />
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

  return <TagSelect rows={counts.tags} chosen={filters.tag} searching={searching} pick={pick} />;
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
  filtering,
}: Readonly<{ topics: boolean; filtering: Filtering }>) {
  return (
    <div className="fl" aria-busy={filtering.loading}>
      <SourceFacet {...filtering} />
      {filtering.loading ? (
        <LoadingFilters />
      ) : (
        <>
          {topics ? <TopicFacet {...filtering} /> : null}
          <TagFacet {...filtering} />
          <ClearFilters filtering={filtering} />
        </>
      )}
    </div>
  );
}
