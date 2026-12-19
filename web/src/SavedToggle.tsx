import { Alert } from "./Alert.tsx";
import { RadioChoice } from "./RadioChoice.tsx";
import type { Restoring } from "./unavailable.ts";
import { useSaveOnPick } from "./use-save-on-pick.ts";

interface SavedToggleText {
  readonly label: string;
  readonly on: string;
  readonly off: string;
  readonly saving: string;
  readonly failed: string;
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
    <div className="stack" aria-busy={form.busy}>
      <span id={labelId} className="label">
        {text.label}
      </span>
      <div role="radiogroup" className="st-seg" aria-labelledby={labelId} aria-describedby={helpId}>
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
      </div>
      <p id={helpId} className="fld-help">
        {help}
      </p>
      <output>{form.busy ? text.saving : null}</output>
      <Alert text={form.error} />
    </div>
  );
}
