import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { LOOK_ROWS, THEME } from "../../../design/system/settings-table.ts";
import { NOT_SAVED } from "../base/text.ts";
import { Alert } from "../kit/Alert.tsx";
import { LABEL_CLASS } from "../kit/field-class.ts";
import type { Look } from "./look.ts";

type LookRow = (typeof LOOK_ROWS)[number];

export const READER_ROWS: ReadonlyArray<LookRow> = LOOK_ROWS.filter(({ key }) => key !== "images");

const PAIRS_CLASS = "grid grid-cols-2";

const COLUMNS_CLASS = { 2: PAIRS_CLASS, 3: "grid grid-cols-3", 4: PAIRS_CLASS } as const;

const WIDE_COLUMNS_CLASS = { ...COLUMNS_CLASS, 4: `${PAIRS_CLASS} md:grid-cols-4` } as const;

function columnsOf(options: LookRow["options"]): keyof typeof COLUMNS_CLASS {
  if (options.length === 3) return 3;

  return options.length === 4 ? 4 : 2;
}

function LookField({ row, look, wide }: Readonly<{ row: LookRow; look: Look; wide: boolean }>) {
  const { settings, themeNote, unsaved, pick } = look;
  const { key, label, options } = row;
  const id = useId();
  const note = row === THEME ? themeNote : null;
  const failed = unsaved.find((each) => each === key);
  const problem = failed === undefined ? null : NOT_SAVED[failed];

  const change = useCallback(
    ({ currentTarget }: Readonly<Pick<ChangeEvent<HTMLInputElement>, "currentTarget">>) => {
      pick(key, currentTarget.value);
    },
    [key, pick],
  );

  return (
    <fieldset className="min-w-0" aria-describedby={`${id}-note ${id}-problem`}>
      <legend className={`${LABEL_CLASS} mb-1`}>{label}</legend>
      <div className={(wide ? WIDE_COLUMNS_CLASS : COLUMNS_CLASS)[columnsOf(options)]}>
        {options.map((option) => (
          <label
            key={option.id}
            htmlFor={`${id}-${option.id}`}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-meta"
          >
            <input
              id={`${id}-${option.id}`}
              type="radio"
              className="size-5 accent-acc"
              name={id}
              value={option.id}
              checked={settings[key] === option.id}
              onChange={change}
            />
            {option.label}
          </label>
        ))}
      </div>
      <p id={`${id}-note`} className="text-meta text-muted">
        {note}
      </p>
      <Alert id={`${id}-problem`} text={problem} />
    </fieldset>
  );
}

export function LookFields({
  look,
  rows,
  wide = false,
}: Readonly<{ look: Look; rows: ReadonlyArray<LookRow>; wide?: boolean }>) {
  return (
    <div className="grid gap-5">
      {rows.map((row) => (
        <LookField key={row.key} row={row} look={look} wide={wide} />
      ))}
    </div>
  );
}
