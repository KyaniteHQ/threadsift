import { useCallback, useState } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import { useInSetting } from "../base/setting-context.ts";
import type { FieldState } from "../base/use-form.ts";
import { FormField } from "./FormField.tsx";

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

function ShowToggle({
  shown,
  toggle,
}: Readonly<Pick<ReturnType<typeof useOwnerKeyVisibility>, "shown" | "toggle">>) {
  return (
    <button
      type="button"
      className={`btn btn-quiet ${useInSetting() ? "-my-px min-h-target min-w-target" : ""}`}
      aria-label={shown ? OWNER_KEY.hide : OWNER_KEY.show}
      onClick={toggle}
    >
      {shown ? OWNER_KEY.hideWord : OWNER_KEY.showWord}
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
}: Readonly<
  Pick<ReturnType<typeof useOwnerKeyVisibility>, "shown" | "toggle"> & {
    field: FieldState;
    label: string;
  }
>) {
  return (
    <FormField field={field} label={label} kind={shown ? SHOWN_INPUT : KEY_INPUT}>
      <ShowToggle shown={shown} toggle={toggle} />
    </FormField>
  );
}
