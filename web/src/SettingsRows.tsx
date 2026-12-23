import { useCallback, useEffect } from "react";

import { loadFaces } from "../../design/system/font-faces.ts";
import { LOOK_ROWS, STYLE, THEME } from "../../design/system/settings-table.ts";
import type { Option, SettingKey, SettingRow } from "../../design/system/settings-table.ts";
import { RadioChoice } from "./RadioChoice.tsx";
import { LOOK_MARK, NOT_SAVED, RESET_LABEL, RESET_NOTE } from "./text.ts";
import type { Look } from "./use-root.ts";

type Choose = (key: SettingKey, id: string) => void;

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

function TileInput(props: ChoiceProps) {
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

function StyleTile({
  choice,
  theme,
  pictured,
}: Readonly<{ choice: ChoiceProps; theme: string; pictured: boolean }>) {
  const { option } = choice;
  const mark = (
    <span className="st-letter" aria-hidden="true">
      {LOOK_MARK}
    </span>
  );

  return (
    <label
      className="st-tile"
      htmlFor={inputIdOf(choice)}
      data-style={option.id}
      data-theme={theme}
    >
      <TileInput {...choice} />
      {pictured ? <span className="st-pic">{mark}</span> : mark}
      <span>{option.label}</span>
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

type LookRow = (typeof LOOK_ROWS)[number];

function Choices({
  row,
  look,
  labelId,
  describedBy,
  pictured,
}: Readonly<{
  row: LookRow;
  look: Look;
  labelId: string;
  describedBy: string | undefined;
  pictured: boolean;
}>) {
  const { settings, pick } = look;
  const choiceOf = (option: Option): ChoiceProps => ({
    row,
    option,
    name: labelId,
    checked: settings[row.key] === option.id,
    choose: pick,
  });

  return (
    <div
      role="radiogroup"
      className={row === STYLE ? "st-tiles" : "st-seg"}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      {row.options.map((option) =>
        row === STYLE ? (
          <StyleTile
            key={option.id}
            choice={choiceOf(option)}
            theme={settings.theme}
            pictured={pictured}
          />
        ) : (
          <Segment key={option.id} {...choiceOf(option)} />
        ),
      )}
    </div>
  );
}

function notesOf(row: LookRow, { themeNote, unsaved }: Look) {
  return [
    { id: "note", text: row === THEME ? themeNote : null, failed: false },
    {
      id: "failed",
      text: row.key !== "size" && unsaved.includes(row.key) ? NOT_SAVED[row.key] : null,
      failed: true,
    },
  ].filter(({ text }) => text !== null);
}

function Row({
  row,
  look,
  idBase,
  pictured,
}: Readonly<{ row: LookRow; look: Look; idBase: string; pictured: boolean }>) {
  const labelId = `${idBase}-${row.key}`;
  const notes = notesOf(row, look);
  const describedBy = notes.map(({ id }) => `${labelId}-${id}`).join(" ");

  return (
    <div className="st-row">
      <span className="st-l" id={labelId}>
        {row.label}
      </span>
      <Choices
        row={row}
        look={look}
        labelId={labelId}
        describedBy={describedBy || undefined}
        pictured={pictured}
      />
      {notes.map(({ id, text, failed }) => (
        <p
          key={id}
          className={failed ? "st-note st-failed" : "st-note"}
          id={`${labelId}-${id}`}
          role={failed ? "alert" : undefined}
        >
          {text}
        </p>
      ))}
    </div>
  );
}

export function SettingsRows({
  look,
  idBase,
  pictured = false,
}: Readonly<{ look: Look; idBase: string; pictured?: boolean }>) {
  useEffect(() => {
    for (const { id } of STYLE.options) void loadFaces(id);
  }, []);

  return LOOK_ROWS.map((row) => (
    <Row key={row.key} row={row} look={look} idBase={idBase} pictured={pictured} />
  ));
}

export function ResetLook({ look, idBase }: Readonly<{ look: Look; idBase: string }>) {
  const noteId = `${idBase}-reset-note`;

  return (
    <>
      <button
        type="button"
        className="btn st-reset"
        data-focus-key="reset"
        aria-describedby={noteId}
        onClick={look.reset}
      >
        {RESET_LABEL}
      </button>
      <p className="st-foot-note" id={noteId}>
        {RESET_NOTE}
      </p>
    </>
  );
}
