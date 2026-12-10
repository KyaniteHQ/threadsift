import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import type { CountedName } from "../../src/core/contract/filter-counts-contract.ts";
import { filled } from "./filled.ts";
import { Icon } from "./Icon.tsx";
import { plural } from "./plural.ts";
import {
  ALL_CHOICE,
  ALL_ROWS,
  ANY_CHOICE,
  FILTER_GROUPS,
  NO_ROWS,
  SHOW_FEWER,
  namedOption,
} from "./text.ts";
import { TopicPageLink } from "./TopicLink.tsx";
import { useToggle } from "./use-toggle.ts";

const SHOWN_ROWS = 5;

interface Segment<Key extends string> {
  readonly key: Key | null;
  readonly label: string;
  readonly name?: string;
  readonly count: number;
}

export type SegmentsKind = "chips" | "segments" | "rows";

const KIND: Readonly<
  Record<SegmentsKind, Readonly<{ group: string; button: string; labelInside: boolean }>>
> = {
  chips: { group: "fl-g", button: "fl-chip", labelInside: true },
  segments: { group: "fl-seg", button: "fl-seg-b", labelInside: false },
  rows: { group: "fl-rows", button: "fl-row", labelInside: false },
};

function FilterButton<Key extends string>({
  className,
  value,
  label,
  count,
  pressed,
  pick,
  ariaLabel,
  labelledBy,
}: Readonly<{
  className: string;
  value: Key | null;
  label: string;
  count: number;
  pressed: boolean;
  pick: (key: Key | null) => void;
  ariaLabel?: string | undefined;
  labelledBy?: string;
}>) {
  const id = useId();

  const press = useCallback(() => {
    pick(pressed ? null : value);
  }, [pick, pressed, value]);

  return (
    <button
      type="button"
      id={id}
      className={className}
      aria-pressed={pressed}
      aria-label={ariaLabel}
      aria-labelledby={labelledBy === undefined ? undefined : `${id} ${labelledBy}`}
      onClick={press}
    >
      <bdi dir="auto">{label}</bdi> <span className="fl-n">{count}</span>
    </button>
  );
}

export function Segments<Key extends string>({
  name,
  segments,
  chosen,
  kind,
  pick,
}: Readonly<{
  name: string;
  segments: ReadonlyArray<Segment<Key>>;
  chosen: Key | null;
  kind: SegmentsKind;
  pick: (key: Key | null) => void;
}>) {
  const { group, button, labelInside } = KIND[kind];
  const label = (
    <span className="label" aria-hidden="true">
      {name}
    </span>
  );
  const fieldset = (
    <fieldset className={group} aria-label={name}>
      {labelInside ? label : null}
      {segments.map((segment) => (
        <FilterButton
          key={segment.key ?? ALL_CHOICE}
          className={button}
          value={segment.key}
          label={segment.label}
          count={segment.count}
          pressed={segment.key === chosen}
          pick={pick}
          ariaLabel={segment.name}
        />
      ))}
    </fieldset>
  );

  return labelInside ? (
    fieldset
  ) : (
    <div className="fl-group">
      {label}
      {fieldset}
    </div>
  );
}

export function withAll<Key extends string>(
  segments: ReadonlyArray<Segment<Key>>,
  allName: Readonly<{ one: string; many: string }>,
): ReadonlyArray<Segment<Key>> {
  const sum = segments.reduce((all, segment) => all + segment.count, 0);

  return [
    { key: null, label: ALL_CHOICE, name: plural(sum, allName.one, allName.many), count: sum },
    ...segments,
  ];
}

function visibleRows(
  rows: ReadonlyArray<CountedName>,
  chosen: string | null,
  searching: boolean,
): ReadonlyArray<CountedName> {
  return searching ? rows.filter((row) => row.count > 0 || row.key === chosen) : rows;
}

function MoreRows({
  facet,
  count,
  all,
  toggle,
}: Readonly<{ facet: "topic" | "tag"; count: number; all: boolean; toggle: () => void }>) {
  return (
    <button type="button" className="fl-link" aria-expanded={all} onClick={toggle}>
      {all ? SHOW_FEWER : filled(ALL_ROWS[facet], { count: String(count) })}
    </button>
  );
}

function Rows({
  facet,
  rows,
  chosen,
  searching,
  pick,
  id,
  heading,
}: Readonly<{
  facet: "topic" | "tag";
  rows: ReadonlyArray<CountedName>;
  chosen: string | null;
  searching: boolean;
  pick: (key: string | null) => void;
  id: string;
  heading: string;
}>) {
  const [all, toggleAll] = useToggle(false);
  const visible = visibleRows(rows, chosen, searching);

  const shown = all
    ? visible
    : visible.filter((row, index) => index < SHOWN_ROWS || row.key === chosen);

  return (
    <fieldset id={id} className="fl-rows" aria-label={FILTER_GROUPS[facet]}>
      {rows.length === 0 ? <p className="list-hint">{NO_ROWS[facet]}</p> : null}
      {shown.map((row) => (
        <FilterButton
          key={row.key}
          className="fl-row"
          value={row.key}
          label={row.name}
          count={row.count}
          pressed={row.key === chosen}
          pick={pick}
          labelledBy={heading}
        />
      ))}
      {visible.length > SHOWN_ROWS ? (
        <MoreRows facet={facet} count={visible.length} all={all} toggle={toggleAll} />
      ) : null}
    </fieldset>
  );
}

export function RowGroup({
  facet,
  rows,
  chosen,
  searching,
  startsOpen,
  pick,
}: Readonly<{
  facet: "topic" | "tag";
  rows: ReadonlyArray<CountedName>;
  chosen: string | null;
  searching: boolean;
  startsOpen: boolean;
  pick: (key: string | null) => void;
}>) {
  const [open, toggle] = useToggle(startsOpen);
  const listId = useId();
  const headingId = useId();

  return (
    <div className="fl-group">
      <button
        type="button"
        className="fl-group-h"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={toggle}
      >
        <span id={headingId} className="label">
          {FILTER_GROUPS[facet]}
        </span>
        <Icon name="chevron" className="ic ic-s" />
      </button>
      {open ? (
        <Rows
          facet={facet}
          rows={rows}
          chosen={chosen}
          searching={searching}
          pick={pick}
          id={listId}
          heading={headingId}
        />
      ) : null}
      {facet === "topic" && chosen !== null ? <TopicPageLink topicKey={chosen} /> : null}
    </div>
  );
}

export function NamedSelect({
  facet,
  rows,
  chosen,
  searching,
  pick,
}: Readonly<{
  facet: "topic" | "tag";
  rows: ReadonlyArray<CountedName>;
  chosen: string | null;
  searching: boolean;
  pick: (key: string | null) => void;
}>) {
  const id = useId();

  const change = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      pick(event.target.value === "" ? null : event.target.value);
    },
    [pick],
  );

  return (
    <div className="fl-g">
      <label className="fl-g" htmlFor={id}>
        <span className="label">{FILTER_GROUPS[facet]}</span>
        <select id={id} className="fl-sel" value={chosen ?? ""} onChange={change}>
          <option value="">{ANY_CHOICE[facet]}</option>
          {visibleRows(rows, chosen, searching).map((row) => (
            <option key={row.key} value={row.key}>
              {namedOption(row.name, row.count)}
            </option>
          ))}
        </select>
      </label>
      {facet === "topic" && chosen !== null ? <TopicPageLink topicKey={chosen} /> : null}
    </div>
  );
}
