import { useCallback, useState } from "react";

import type { RefusalCode } from "../../src/core/contract/access-contract.ts";
import { logIn } from "./access-api.ts";
import { LOGIN } from "./access-text.ts";
import { useOwnerKeyVisibility } from "./OwnerKeyField.tsx";
import { useField, useSubmit } from "./use-form.ts";

const LOGIN_ERRORS: Readonly<Partial<Record<RefusalCode | "failed", string>>> = {
  "wrong-owner-key": LOGIN.wrong,
  "owner-key-changed": LOGIN.changed,
};

export function useLogin(signedIn: () => void) {
  const key = useField();
  const visibility = useOwnerKeyVisibility();
  const { hide } = visibility;
  const { fail, clear, value } = key;
  const [resetRequired, setResetRequired] = useState(false);

  const run = useCallback(async () => {
    fail(null);
    const result = await logIn(value);
    if (result.kind === "ok") {
      signedIn();
      return;
    }

    clear();
    hide();
    if (result.kind === "owner-key-required") {
      setResetRequired(true);
    } else {
      fail(LOGIN_ERRORS[result.kind] ?? LOGIN.unreachable);
    }
  }, [clear, fail, hide, signedIn, value]);

  return { key, visibility, resetRequired, ...useSubmit(run) };
}
