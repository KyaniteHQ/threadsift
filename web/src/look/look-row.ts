import { THEME } from "../../../design/system/settings-table.ts";
import type {
  Option,
  SettingKey,
  SettingRow,
  LOOK_ROWS,
} from "../../../design/system/settings-table.ts";
import { NOT_SAVED } from "../base/text.ts";
import type { Look } from "./look.ts";

export type ChoiceProps = Readonly<{
  row: SettingRow;
  option: Option;
  name: string;
  checked: boolean;
  choose: (key: SettingKey, id: string) => void;
}>;

export function inputIdOf({ name, option }: ChoiceProps): string {
  return `${name}-${option.id}`;
}

export function focusKeyOf({ row, option }: ChoiceProps): string {
  return `${row.key}:${option.id}`;
}

type LookRow = (typeof LOOK_ROWS)[number];

export function choiceOf(
  { settings, pick }: Look,
  row: LookRow,
  option: Option,
  name: string,
): ChoiceProps {
  return { row, option, name, checked: settings[row.key] === option.id, choose: pick };
}

export interface RowProps {
  readonly row: LookRow;
  readonly look: Look;
  readonly labelId: string;
}

export function notesOf(row: LookRow, { themeNote, unsaved }: Look) {
  return [
    { id: "note", text: row === THEME ? themeNote : null, failed: false },
    {
      id: "failed",
      text: row.key !== "size" && unsaved.includes(row.key) ? NOT_SAVED[row.key] : null,
      failed: true,
    },
  ].filter(({ text }) => text !== null);
}

export function describedBy({ row, look, labelId }: RowProps): string | undefined {
  const ids = notesOf(row, look).map(({ id }) => `${labelId}-${id}`);

  return ids.length === 0 ? undefined : ids.join(" ");
}
