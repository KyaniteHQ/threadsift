import { useCallback, useId } from "react";
import type { ChangeEvent, ReactNode } from "react";

import { FIELD_CLASS } from "./field-class.ts";
import { FieldName } from "./FieldName.tsx";
import { NOTE_CLASS } from "./form-class.ts";
import { joined } from "./FormField.tsx";
import { Icon } from "./Icon.tsx";

export function SelectField({
  name,
  label,
  value,
  help,
  hint,
  busy,
  change,
  children,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  help?: string | undefined;
  hint?: string | undefined;
  busy: boolean;
  change: (value: string) => void;
  children: ReactNode;
}>) {
  const id = useId();
  const helpId = help === undefined ? undefined : `${id}-help`;
  const hintId = hint === undefined ? undefined : `${id}-hint`;

  const pick = useCallback(
    ({ target }: ChangeEvent<HTMLSelectElement>) => {
      if (!busy) change(target.value);
    },
    [busy, change],
  );

  return (
    <div className="grid gap-1">
      <FieldName control={id} name={label} help={help} helpId={helpId} />
      <span className="relative block">
        <select
          id={id}
          name={name}
          className={`${FIELD_CLASS} appearance-none pe-11`}
          value={value}
          aria-describedby={joined(helpId, hintId)}
          aria-disabled={busy || undefined}
          onChange={pick}
        >
          {children}
        </select>
        <Icon name="chevron" className="pointer-events-none absolute inset-e-3 top-3 size-5" />
      </span>
      {hint === undefined ? null : (
        <p id={hintId} className={NOTE_CLASS}>
          {hint}
        </p>
      )}
    </div>
  );
}
