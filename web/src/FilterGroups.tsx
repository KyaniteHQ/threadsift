import { useCallback, useId, useState } from "react";
import type { ChangeEvent, SyntheticEvent } from "react";

import type { CountedName } from "../../src/core/contract/filter-counts-contract.ts";
import { filled } from "./filled.ts";
import { Icon } from "./Icon.tsx";
import { plural } from "./plural.ts";
import { SourceLogo } from "./SourceLogo.tsx";
import type { LogoSource } from "./SourceLogo.tsx";
import {
  ALL_CHOICE,
  ALL_ROWS,
  ANY_CHOICE,
  FILTER_GROUPS,
  NO_ROWS,
  SHOW_FEWER,
  namedOption,
} from "./text.ts";
import { Tooltip } from "./Tooltip.tsx";
import { TopicPageLink } from "./TopicLink.tsx";
import { useToggle } from "./use-toggle.ts";

const SHOWN_ROWS = 5;

interface Segment<Key extends string> {
  readonly key: Key | null;
  readonly label: string;
  readonly name?: string;
  readonly logo?: LogoSource | undefined;
  readonly count: number;
}

export type SegmentsKind = "chips" | "rows";

const KIND: Readonly<
  Record<SegmentsKind, Readonly<{ group: string; button: string; labelInside: boolean }>>
> = {
  chips: { group: "fl-g", button: "fl-chip", labelInside: true },
  rows: { group: "fl-rows fl-src", button: "fl-row", labelInside: false },
};

function FilterButton<Key extends string>({
  className,
  value,
  label,
  logo,
  count,
  pressed,
  pick,
  ariaLabel,
  labelledBy,
}: Readonly<{
  className: string;
  value: Key | null;
  label: string;
  logo?: LogoSource | undefined;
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

  const button = (
    <button
      type="button"
      id={id}
      className={className}
      aria-pressed={pressed}
      aria-label={logo === undefined ? ariaLabel : label}
      aria-labelledby={labelledBy === undefined ? undefined : `${id} ${labelledBy}`}
      onClick={press}
    >
      {logo === undefined ? (
        <>
          <bdi dir="auto">{label}</bdi> <span className="fl-n">{count}</span>
        </>
      ) : (
        <SourceLogo source={logo} />
      )}
    </button>
  );

  return logo === undefined ? button : <Tooltip text={label}>{button}</Tooltip>;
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
          logo={segment.logo}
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

interface RowProps {
  readonly facet: "topic" | "tag";
  readonly rows: ReadonlyArray<CountedName>;
  readonly chosen: string | null;
  readonly searching: boolean;
  readonly pick: (key: string | null) => void;
}

function Rows({
  facet,
  rows,
  chosen,
  searching,
  pick,
  heading,
}: Readonly<RowProps & { heading: string }>) {
  const [all, toggleAll] = useToggle(false);
  const visible = visibleRows(rows, chosen, searching);

  const shown = all
    ? visible
    : visible.filter((row, index) => index < SHOWN_ROWS || row.key === chosen);

  return (
    <fieldset className="fl-rows" aria-label={FILTER_GROUPS[facet]}>
      {rows.length === 0 ? <p className="fl-empty">{NO_ROWS[facet]}</p> : null}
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

export function RowGroup({ startsOpen, ...props }: Readonly<RowProps & { startsOpen: boolean }>) {
  const { facet, chosen } = props;
  const [open, setOpen] = useState(startsOpen);
  const sync = useCallback((event: SyntheticEvent<HTMLDetailsElement>) => {
    setOpen(event.currentTarget.open);
  }, []);
  const headingId = useId();

  return (
    <div className="fl-group">
      <details open={startsOpen} onToggle={sync}>
        <summary className="fl-group-h">
          <span id={headingId} className="label">
            {FILTER_GROUPS[facet]}
          </span>
          <Icon name="chevron" className="ic ic-s" />
        </summary>
        {open ? <Rows {...props} heading={headingId} /> : null}
      </details>
      {facet === "topic" && chosen !== null ? <TopicPageLink topicKey={chosen} /> : null}
    </div>
  );
}

export function NamedSelect({ facet, rows, chosen, searching, pick }: Readonly<RowProps>) {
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
