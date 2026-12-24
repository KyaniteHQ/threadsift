import { useCallback, useId } from "react";
import type { ChangeEvent } from "react";

import { Icon } from "./Icon.tsx";

interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

export function PlainSelect<Value extends string>({
  label,
  labelHidden = false,
  options,
  value,
  onChange,
}: Readonly<{
  label: string;
  labelHidden?: boolean;
  options: ReadonlyArray<SelectOption<Value>>;
  value: Value;
  onChange: (value: Value) => void;
}>) {
  const id = useId();

  const change = useCallback(
    ({ target }: ChangeEvent<HTMLSelectElement>) => {
      const next = options.find((option) => option.value === target.value);

      if (next !== undefined) onChange(next.value);
    },
    [onChange, options],
  );

  return (
    <label className="sel" htmlFor={id}>
      <span className={labelHidden ? "vh" : "label"}>{label}</span>
      <span className="sel-box">
        <select id={id} value={value} onChange={change}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon name="chevron" className="ic ic-s" />
      </span>
    </label>
  );
}
