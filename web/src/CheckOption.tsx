import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { useInSetting } from "./setting-context.ts";

const IN_SETTING = {
  label: "inline-flex min-h-target cursor-pointer items-center gap-s2 text-body",
  input: "m-0 size-(--ic-m) flex-none",
  hint: "vh",
} as const;

const ON_PAGE = { label: "tok-scope-name", input: undefined, hint: "fld-help" } as const;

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
  const classes = useInSetting() ? IN_SETTING : ON_PAGE;

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(event.currentTarget.checked);
    },
    [onChange],
  );

  return (
    <>
      <label className={classes.label} htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          className={classes.input}
          name={name}
          value={value}
          checked={checked}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={change}
        />
        {label}
      </label>
      <p id={hintId} className={classes.hint}>
        {hint}
      </p>
    </>
  );
}
