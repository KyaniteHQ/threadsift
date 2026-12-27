import type { Restoring } from "../base/unavailable.ts";
import { Alert } from "../kit/Alert.tsx";
import { RadioChoice } from "../kit/RadioChoice.tsx";
import { Choices, SETTING_STATUS, SettingRow } from "../kit/SettingParts.tsx";
import type { LostAnswer } from "../kit/use-settings-action.ts";
import { useSaveOnPick } from "../look/use-save-on-pick.ts";

interface SavedToggleText {
  readonly label: string;
  readonly on: string;
  readonly off: string;
  readonly saving: string;
  readonly failed: LostAnswer;
  readonly restoring: string;
}

export function SavedToggle<View extends object>({
  id,
  text,
  value,
  help,
  save,
  changed,
}: Readonly<{
  id: string;
  text: SavedToggleText;
  value: boolean;
  help: string;
  save: (value: boolean) => Promise<View | Restoring>;
  changed: (view: View) => void;
}>) {
  const form = useSaveOnPick({ save, changed, texts: text });
  const labelId = `${id}-label`;
  const helpId = `${id}-help`;
  const choices = [
    { choice: true, label: text.on, key: "on" },
    { choice: false, label: text.off, key: "off" },
  ] as const;

  return (
    <div aria-busy={form.busy}>
      <SettingRow id={labelId} name={text.label} help={help} helpId={helpId}>
        <Choices labelledBy={labelId} describedBy={helpId}>
          {choices.map(({ choice, label, key }) => (
            <RadioChoice
              key={key}
              id={`${id}-${key}`}
              name={labelId}
              value={choice}
              label={label}
              checked={value === choice}
              busy={form.busy}
              pick={form.pick}
            />
          ))}
        </Choices>
      </SettingRow>
      <output className={SETTING_STATUS}>{form.busy ? text.saving : null}</output>
      <Alert text={form.error} />
    </div>
  );
}
