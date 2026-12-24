import { Alert } from "./Alert.tsx";
import { notesOf } from "./look-row.ts";
import type { RowProps } from "./look-row.ts";
import { SETTING_NOTE, SETTING_PROBLEM } from "./SettingParts.tsx";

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
