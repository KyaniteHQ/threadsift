import { LookNotes } from "./LookNotes.tsx";
import { Choices, SettingRow } from "./SettingParts.tsx";
import { choiceOf, describedBy, Segment } from "./SettingsRows.tsx";
import type { RowProps } from "./SettingsRows.tsx";

export function LookChoices(props: RowProps) {
  const { row, look, labelId } = props;

  return (
    <div>
      <SettingRow id={labelId} name={row.label}>
        <Choices labelledBy={labelId} describedBy={describedBy(props)}>
          {row.options.map((option) => (
            <Segment key={option.id} {...choiceOf(look, row, option, labelId)} />
          ))}
        </Choices>
      </SettingRow>
      <LookNotes {...props} />
    </div>
  );
}
