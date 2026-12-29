import { useCallback } from "react";

import { CHOICE } from "./SettingParts.tsx";

export function RadioChoice<Value>({
  id,
  name,
  value,
  label,
  checked,
  busy = false,
  inputValue,
  focusKey,
  pick,
}: Readonly<{
  id: string;
  name: string;
  value: Value;
  label: string;
  checked: boolean;
  busy?: boolean;
  inputValue?: string;
  focusKey?: string;
  pick: (value: Value) => void;
}>) {
  const choose = useCallback(() => {
    pick(value);
  }, [pick, value]);

  return (
    <label className={CHOICE} htmlFor={id}>
      <input
        id={id}
        type="radio"
        className="st-in"
        name={name}
        value={inputValue}
        data-focus-key={focusKey}
        checked={checked}
        aria-disabled={busy || undefined}
        onChange={choose}
      />
      {label}
    </label>
  );
}
