import { useCallback, useState } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import type { FieldState } from "../base/use-form.ts";
import { TEXT_BUTTON_CLASS } from "./button-class.ts";
import { FormField } from "./FormField.tsx";
import { SwapText } from "./SwapText.tsx";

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
      className="sr-only"
      name="username"
      autoComplete="username"
      tabIndex={-1}
      aria-hidden="true"
      defaultValue="Threadsift"
    />
  );
}

type Visibility = Readonly<Pick<ReturnType<typeof useOwnerKeyVisibility>, "shown" | "toggle">>;

function ShowToggle({ shown, toggle }: Visibility) {
  return (
    <button
      type="button"
      className={`${TEXT_BUTTON_CLASS} absolute inset-e-0 top-0 px-3`}
      aria-label={shown ? OWNER_KEY.hide : OWNER_KEY.show}
      onClick={toggle}
    >
      <SwapText first={OWNER_KEY.showWord} second={OWNER_KEY.hideWord} swapped={shown} />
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
}: Visibility & Readonly<{ field: FieldState; label: string }>) {
  return (
    <FormField field={field} label={label} kind={shown ? SHOWN_INPUT : KEY_INPUT}>
      <ShowToggle shown={shown} toggle={toggle} />
    </FormField>
  );
}
