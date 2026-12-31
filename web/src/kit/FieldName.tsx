import { LABEL_CLASS } from "./field-class.ts";
import { HelpTip } from "./HelpTip.tsx";

export interface Named {
  readonly name: string;
  readonly help?: string | undefined;
  readonly helpId?: string | undefined;
}

export function FieldName({ control, name, help, helpId }: Readonly<Named & { control: string }>) {
  return (
    <span className="flex items-center">
      <label className={LABEL_CLASS} htmlFor={control}>
        {name}
      </label>
      {help === undefined ? null : <HelpTip id={helpId} name={name} text={help} />}
    </span>
  );
}
