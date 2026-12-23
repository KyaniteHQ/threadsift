import { Alert } from "./Alert.tsx";
import { SETTING_NOTE, SETTING_PROBLEM } from "./SettingParts.tsx";
import { notesOf } from "./SettingsRows.tsx";
import type { RowProps } from "./SettingsRows.tsx";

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
