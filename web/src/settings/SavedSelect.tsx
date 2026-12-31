import type { Restoring } from "../base/unavailable.ts";
import { Alert } from "../kit/Alert.tsx";
import { SelectField } from "../kit/SelectField.tsx";
import { useSaveOnPick } from "./use-save-on-pick.ts";

interface SavedSelectText {
  readonly label: string;
  readonly help: string;
  readonly saving: string;
  readonly failed: string;
  readonly restoring: string;
}

export function SavedSelect<View extends object>({
  name,
  text,
  value,
  options,
  save,
  changed,
}: Readonly<{
  name: string;
  text: SavedSelectText;
  value: string;
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  save: (value: string) => Promise<View | Restoring>;
  changed: (view: View) => void;
}>) {
  const { busy, error, pick } = useSaveOnPick({ save, changed, texts: text });

  return (
    <div className="grid gap-1" aria-busy={busy}>
      <SelectField
        name={name}
        label={text.label}
        value={value}
        hint={busy ? text.saving : text.help}
        busy={busy}
        change={pick}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>
      <output className="sr-only">{busy ? text.saving : null}</output>
      <Alert text={error} />
    </div>
  );
}
