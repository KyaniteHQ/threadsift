import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { useInSetting } from "../base/setting-context.ts";
import { useSending } from "./sending-context.ts";

const IN_SETTING = {
  label: "inline-flex min-h-target cursor-pointer items-center gap-s2 text-body",
  input: "m-0 size-(--ic-m) flex-none",
  hint: "vh",
} as const;

const ON_PAGE = { label: "tok-scope-name", input: undefined, hint: "fld-help" } as const;

function useChange(onChange: (checked: boolean) => void) {
  const sending = useSending();

  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!sending) onChange(event.currentTarget.checked);
    },
    [onChange, sending],
  );
}

export function CheckOption({
  label,
  hint,
  checked,
  onChange,
  name,
  value,
  disabled = false,
  labelId,
}: Readonly<{
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  value?: string;
  disabled?: boolean;
  labelId?: string;
}>) {
  const inputId = useId();
  const hintId = useId();
  const classes = useInSetting() ? IN_SETTING : ON_PAGE;
  const change = useChange(onChange);

  return (
    <>
      <label id={labelId} className={classes.label} htmlFor={inputId}>
        <input
          id={inputId}
          type="checkbox"
          className={classes.input}
          name={name}
          value={value}
          checked={checked}
          disabled={disabled}
          aria-describedby={hint === undefined ? undefined : hintId}
          onChange={change}
        />
        {label}
      </label>
      {hint === undefined ? null : (
        <p id={hintId} className={classes.hint}>
          {hint}
        </p>
      )}
    </>
  );
}
