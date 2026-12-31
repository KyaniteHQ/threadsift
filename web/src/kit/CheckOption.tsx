import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { useSending } from "./sending-context.ts";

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
  const change = useChange(onChange);

  return (
    <div>
      <label
        id={labelId}
        className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-body"
        htmlFor={inputId}
      >
        <input
          id={inputId}
          type="checkbox"
          className="size-5 shrink-0 accent-acc"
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
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      )}
    </div>
  );
}
