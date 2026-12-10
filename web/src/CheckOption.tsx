import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

export function CheckOption({
  label,
  hint,
  checked,
  onChange,
  name,
  value,
  disabled = false,
}: Readonly<{
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  value?: string;
  disabled?: boolean;
}>) {
  const id = useId();
  const hintId = useId();

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(event.currentTarget.checked);
    },
    [onChange],
  );

  return (
    <>
      <label className="tok-scope-name" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          name={name}
          value={value}
          checked={checked}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={change}
        />
        {label}
      </label>
      <p id={hintId} className="fld-help">
        {hint}
      </p>
    </>
  );
}
