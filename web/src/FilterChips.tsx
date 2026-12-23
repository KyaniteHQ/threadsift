import { useCallback, useRef } from "react";
import type { MouseEvent, RefObject } from "react";

import type { CountedName } from "../../src/core/contract/filter-counts-contract.ts";
import type { Choice } from "./filters.ts";
import type { Filtering } from "./Filters.tsx";
import { Icon } from "./Icon.tsx";
import { removeFilterLabel, SOURCE_LABELS } from "./text.ts";

const named = (rows: ReadonlyArray<CountedName>, key: string): string =>
  rows.find((row) => row.key === key)?.name ?? key;

type Chip = Readonly<{ choice: Choice; name: string }>;

function chipsOf({ counts, filters }: Filtering, topics: boolean): ReadonlyArray<Chip> {
  const { source, topic, tag } = filters;

  return [
    ...(source === null
      ? []
      : [{ choice: { facet: "source", value: null }, name: SOURCE_LABELS[source] } as const]),
    ...(topic === null || !topics
      ? []
      : [{ choice: { facet: "topic", value: null }, name: named(counts.topics, topic) } as const]),
    ...(tag === null
      ? []
      : [{ choice: { facet: "tag", value: null }, name: named(counts.tags, tag) } as const]),
  ];
}

function ChipButton({
  chip: { choice, name },
  row,
  after,
  choose,
}: Readonly<{
  chip: Chip;
  row: RefObject<HTMLUListElement | null>;
  after: RefObject<HTMLElement | null>;
  choose: Filtering["choose"];
}>) {
  const remove = useCallback(
    ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
      const other = [...(row.current?.querySelectorAll("button") ?? [])].find(
        (button) => button !== currentTarget,
      );

      (other ?? after.current)?.focus();
      choose(choice);
    },
    [after, choice, choose, row],
  );

  return (
    <button type="button" className="chip" aria-label={removeFilterLabel(name)} onClick={remove}>
      <bdi dir="auto">{name}</bdi>
      <Icon name="close" className="ic ic-s" />
    </button>
  );
}

export function FilterChips({
  filtering,
  topics,
  after,
}: Readonly<{
  filtering: Filtering;
  topics: boolean;
  after: RefObject<HTMLElement | null>;
}>) {
  const row = useRef<HTMLUListElement>(null);
  const chips = chipsOf(filtering, topics);

  return chips.length === 0 ? null : (
    <ul ref={row} role="list" className="chips">
      {chips.map((chip) => (
        <li key={chip.choice.facet}>
          <ChipButton chip={chip} row={row} after={after} choose={filtering.choose} />
        </li>
      ))}
    </ul>
  );
}
