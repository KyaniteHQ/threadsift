import { Fragment, useCallback, useEffect } from "react";
import type { ChangeEvent } from "react";

import { FONT_FACES, loadFaces } from "../../design/system/font-faces.ts";
import { SETTINGS, STYLE, THEME } from "../../design/system/settings-table.ts";
import type {
  Option,
  SettingKey,
  SettingRow,
  Settings,
} from "../../design/system/settings-table.ts";
import { Icon } from "./Icon.tsx";
import { RadioChoice } from "./RadioChoice.tsx";
import { FONT_LOAD_FAILED, LOOK_MARK, LOOK_SAMPLE_TITLE, LOOK_SAMPLE_TEXT } from "./text.ts";
import type { FontPick } from "./use-settings.ts";

type Choose = (key: SettingKey, id: string) => void;

type ControlProps = Readonly<{
  row: SettingRow;
  value: string;
  labelId: string;
  controlId: string;
  noteId: string | undefined;
  choose: Choose;
}>;

function SelectControl({ row, value, controlId, noteId, choose }: ControlProps) {
  const change = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      choose(row.key, event.target.value);
    },
    [choose, row.key],
  );

  return (
    <select
      id={controlId}
      data-focus-key={row.key}
      className="st-sel"
      aria-describedby={noteId}
      value={value}
      onChange={change}
    >
      {row.options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

type ChoiceProps = Readonly<{
  row: SettingRow;
  option: Option;
  name: string;
  checked: boolean;
  choose: Choose;
}>;

function inputIdOf({ name, option }: ChoiceProps): string {
  return `${name}-${option.id}`;
}

function ChoiceInput(props: ChoiceProps) {
  const { row, option, name, checked, choose } = props;

  const pick = useCallback(() => {
    choose(row.key, option.id);
  }, [choose, row.key, option.id]);

  return (
    <input
      id={inputIdOf(props)}
      data-focus-key={`${row.key}:${option.id}`}
      type="radio"
      className="st-in"
      name={name}
      value={option.id}
      checked={checked}
      aria-label={option.label}
      onChange={pick}
    />
  );
}

function Swatch(props: ChoiceProps) {
  return (
    <label
      className="st-sw"
      htmlFor={inputIdOf(props)}
      {...{ [props.row.attribute]: props.option.id }}
    >
      <ChoiceInput {...props} />
    </label>
  );
}

function Tile(props: ChoiceProps) {
  return (
    <label
      className="st-tile"
      htmlFor={inputIdOf(props)}
      data-style={props.option.id}
      data-font={props.option.writes?.font}
      data-accent={props.option.writes?.accent}
    >
      <ChoiceInput {...props} />
      <span className="st-letter" aria-hidden="true">
        {LOOK_MARK}
      </span>
      <span>{props.option.label}</span>
    </label>
  );
}

function Segment(props: ChoiceProps) {
  const { choose, row } = props;

  const pick = useCallback(
    (id: string) => {
      choose(row.key, id);
    },
    [choose, row.key],
  );

  return (
    <RadioChoice
      id={inputIdOf(props)}
      name={props.name}
      value={props.option.id}
      label={props.option.label}
      checked={props.checked}
      inputValue={props.option.id}
      focusKey={`${props.row.key}:${props.option.id}`}
      pick={pick}
    />
  );
}

const BUTTON_GROUPS = {
  segments: { Choice: Segment, className: "st-seg" },
  swatches: { Choice: Swatch, className: "st-sws" },
  tiles: { Choice: Tile, className: "st-tiles" },
};

function Control(props: ControlProps) {
  const { row, value, labelId, noteId, choose } = props;
  if (row.kind === "select") return <SelectControl {...props} />;
  const { Choice, className } = BUTTON_GROUPS[row.kind];

  return (
    <div
      role="radiogroup"
      className={className}
      aria-labelledby={labelId}
      aria-describedby={noteId}
    >
      {row.options.map((option) => (
        <Choice
          key={option.id}
          row={row}
          option={option}
          name={labelId}
          checked={value === option.id}
          choose={choose}
        />
      ))}
    </div>
  );
}

function RowLabel({
  row,
  labelId,
  controlId,
}: Readonly<{ row: SettingRow; labelId: string; controlId: string }>) {
  return row.kind === "select" ? (
    <label className="st-l" htmlFor={controlId}>
      {row.label}
    </label>
  ) : (
    <span className="st-l" id={labelId}>
      {row.label}
    </span>
  );
}

function Row({
  row,
  value,
  busy,
  note,
  idBase,
  choose,
}: Readonly<{
  row: SettingRow;
  value: string;
  busy: boolean;
  note: string | null;
  idBase: string;
  choose: Choose;
}>) {
  const labelId = `${idBase}-${row.key}`;
  const controlId = `${labelId}-control`;
  const noteId = `${labelId}-note`;

  return (
    <div className="st-row" aria-busy={busy || undefined}>
      <RowLabel row={row} labelId={labelId} controlId={controlId} />
      <Control
        row={row}
        value={value}
        labelId={labelId}
        controlId={controlId}
        noteId={note === null ? undefined : noteId}
        choose={choose}
      />
      {note === null ? null : (
        <p className="st-note" id={noteId} role={row.key === "font" ? "alert" : undefined}>
          {note}
        </p>
      )}
    </div>
  );
}

export function SettingsRows({
  settings,
  themeNote,
  fontPick,
  idBase,
  choose,
}: Readonly<{
  settings: Settings;
  themeNote: string | null;
  fontPick: FontPick;
  idBase: string;
  choose: Choose;
}>) {
  useEffect(() => {
    for (const { writes } of STYLE.options) {
      if (writes !== undefined) void loadFaces(FONT_FACES[writes.font]);
    }
  }, []);
  const loadingFont = fontPick?.state === "loading" ? fontPick.font : null;
  const fontNote = fontPick?.state === "failed" ? FONT_LOAD_FAILED : null;
  return SETTINGS.filter((row) => !("panel" in row && row.panel === "omit")).map((row) => (
    <Fragment key={row.key}>
      <Row
        row={row}
        value={row.key === "font" && loadingFont !== null ? loadingFont : settings[row.key]}
        busy={row.key === "font" && loadingFont !== null}
        note={row.key === "font" ? fontNote : row === THEME ? themeNote : null}
        idBase={idBase}
        choose={choose}
      />
      {"panel" in row && row.panel === "sample" ? (
        <div className="st-sample" data-font={settings.font}>
          <span className="it-share" aria-hidden="true" />
          <div className="st-sample-row">
            <Icon name="picture" className="ic" />
            <span>{LOOK_SAMPLE_TITLE}</span>
          </div>
          <p>{LOOK_SAMPLE_TEXT}</p>
        </div>
      ) : null}
    </Fragment>
  ));
}
