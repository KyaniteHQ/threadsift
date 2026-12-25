import { Alert } from "../kit/Alert.tsx";
import { SETTING_NOTE, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { notesOf } from "./look-row.ts";
import type { RowProps } from "./look-row.ts";

export function LookNotes({ row, look, labelId }: RowProps) {
  return notesOf(row, look).map(({ id, text, failed }) => {
    const noteId = `${labelId}-${id}`;

    return failed ? (
      <Alert key={id} id={noteId} className={SETTING_PROBLEM} text={text} />
    ) : (
      <p key={id} id={noteId} className={SETTING_NOTE}>
        {text}
      </p>
    );
  });
}
