import { useCallback, useState } from "react";

import { OWNER_KEY } from "./access-text.ts";
import { FormField } from "./FormField.tsx";
import { Icon } from "./Icon.tsx";
import { useInSetting } from "./setting-context.ts";
import type { FieldState } from "./use-form.ts";

export function useOwnerKeyVisibility() {
  const [shown, setShown] = useState(false);

  const toggle = useCallback(() => {
    setShown((current) => !current);
  }, []);

  const hide = useCallback(() => {
    setShown(false);
  }, []);

  return { shown, toggle, hide };
}

export function UsernameHint() {
  return (
    <input
      type="text"
      className="vh"
      name="username"
      autoComplete="username"
      tabIndex={-1}
      aria-hidden="true"
      defaultValue="Threadsift"
    />
  );
}

function ShowToggle({ shown, toggle }: Readonly<{ shown: boolean; toggle: () => void }>) {
  return (
    <button
      type="button"
      className={`btn btn-plain btn-icon ${useInSetting() ? "-my-px min-h-target min-w-target" : ""}`}
      aria-label={OWNER_KEY.show}
      aria-pressed={shown}
      onClick={toggle}
    >
      <Icon name={shown ? "eye-off" : "eye"} className="ic" />
    </button>
  );
}

const KEY_INPUT = {
  name: "owner-key",
  type: "password",
  autoComplete: "current-password",
  required: true,
} as const;
const SHOWN_INPUT = { ...KEY_INPUT, type: "text" } as const;

export function OwnerKeyField({
  field,
  label,
  shown,
  toggle,
}: Readonly<{
  field: FieldState;
  label: string;
  shown: boolean;
  toggle: () => void;
}>) {
  return (
    <FormField field={field} label={label} kind={shown ? SHOWN_INPUT : KEY_INPUT}>
      <ShowToggle shown={shown} toggle={toggle} />
    </FormField>
  );
}
