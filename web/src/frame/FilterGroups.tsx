import { useCallback, useId, useMemo } from "react";
import type { ReactNode } from "react";

import type {
  CountedName,
  CountedTopic,
} from "../../../src/core/contract/filter-counts-contract.ts";
import { ANY_TAG, FILTER_GROUPS, NO_TOPICS } from "../base/text.ts";
import { useToggle } from "../base/use-toggle.ts";
import { PlainSelect } from "../kit/PlainSelect.tsx";
import { Tooltip } from "../kit/Tooltip.tsx";
import { MoreTopics } from "./MoreTopics.tsx";
import { SourceLogo } from "./SourceLogo.tsx";
import type { LogoSource } from "./SourceLogo.tsx";
import { useOffChoice } from "./use-off-choice.ts";

const SHOWN_ROWS = 5;

interface Choice<Key extends string> {
  readonly key: Key | null;
  readonly label: string;
  readonly logo?: LogoSource | undefined;
  readonly color?: number | undefined;
  readonly count: number;
}

function ChoiceButton<Key extends string>({
  choice: { key, label, logo, color, count },
  pressed,
  pick,
}: Readonly<{ choice: Choice<Key>; pressed: boolean; pick: (key: Key | null) => void }>) {
  const press = useCallback(() => {
    pick(pressed ? null : key);
  }, [key, pick, pressed]);

  const off = useOffChoice(count === 0 && !pressed, press);

  const button = (
    <button
      type="button"
      className="fl-choice"
      data-topic={color}
      aria-pressed={pressed}
      aria-label={logo === undefined ? undefined : label}
      {...off}
    >
      {logo === undefined ? <bdi dir="auto">{label}</bdi> : <SourceLogo source={logo} />}
    </button>
  );

  return logo === undefined ? button : <Tooltip text={label}>{button}</Tooltip>;
}

export function ChoiceGroup<Key extends string>({
  facet,
  choices,
  chosen,
  pick,
  children = null,
}: Readonly<{
  facet: "source" | "topic";
  choices: ReadonlyArray<Choice<Key>>;
  chosen: Key | null;
  pick: (key: Key | null) => void;
  children?: ReactNode;
}>) {
  const headingId = useId();

  return (
    <fieldset className="fl-group" data-facet={facet} aria-labelledby={headingId}>
      <span id={headingId} className="fl-h label">
        {FILTER_GROUPS[facet]}
      </span>
      {choices.map((choice) => (
        <ChoiceButton
          key={choice.key ?? ""}
          choice={choice}
          pressed={choice.key === chosen}
          pick={pick}
        />
      ))}
      {children}
    </fieldset>
  );
}

interface NamedProps<Row extends CountedName = CountedName> {
  readonly rows: ReadonlyArray<Row>;
  readonly chosen: string | null;
  readonly searching: boolean;
  readonly pick: (key: string | null) => void;
}

function visibleRows<Row extends CountedName>({
  rows,
  chosen,
  searching,
}: Readonly<Omit<NamedProps<Row>, "pick">>): ReadonlyArray<Row> {
  return searching ? rows.filter((row) => row.count > 0 || row.key === chosen) : rows;
}

function shortRows<Row extends CountedName>(
  rows: ReadonlyArray<Row>,
  chosen: string | null,
): ReadonlyArray<Row> {
  return rows.filter((row, index) => index < SHOWN_ROWS || row.key === chosen);
}

export function TopicGroup({ rows, chosen, searching, pick }: Readonly<NamedProps<CountedTopic>>) {
  const [all, toggleAll] = useToggle(false);

  const visible = useMemo(
    () => visibleRows({ rows, chosen, searching }),
    [chosen, rows, searching],
  );

  const choices = useMemo(
    () =>
      (all ? visible : shortRows(visible, chosen)).map(({ key, name, color, count }) => ({
        key,
        label: name,
        color,
        count,
      })),
    [all, chosen, visible],
  );

  if (rows.length > 0 && visible.length === 0) return null;

  return (
    <ChoiceGroup facet="topic" choices={choices} chosen={chosen} pick={pick}>
      {rows.length === 0 ? <p className="fl-empty">{NO_TOPICS}</p> : null}
      {visible.length > SHOWN_ROWS ? <MoreTopics all={all} toggle={toggleAll} /> : null}
    </ChoiceGroup>
  );
}

export function TagSelect({ rows, chosen, searching, pick }: Readonly<NamedProps>) {
  const options = useMemo(
    () => [
      { value: "", label: ANY_TAG },
      ...visibleRows({ rows, chosen, searching }).map(({ key, name }) => ({
        value: key,
        label: name,
      })),
    ],
    [chosen, rows, searching],
  );

  const change = useCallback(
    (next: string) => {
      pick(next === "" ? null : next);
    },
    [pick],
  );

  return (
    <div className="fl-group" data-facet="tag">
      <PlainSelect
        label={FILTER_GROUPS.tag}
        options={options}
        value={chosen ?? ""}
        onChange={change}
      />
    </div>
  );
}
