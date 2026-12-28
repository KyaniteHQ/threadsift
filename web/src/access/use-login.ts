import { useCallback, useState } from "react";

import type { RefusalCode } from "../../../src/core/contract/access-contract.ts";
import { LOGIN } from "../base/access-text.ts";
import { useField, useSubmit } from "../base/use-form.ts";
import { logIn } from "../data/access-api.ts";
import { useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";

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

    hide();
    if (result.kind === "owner-key-required") {
      clear();
      setResetRequired(true);
      return;
    }

    const refusal = LOGIN_ERRORS[result.kind];
    if (refusal !== undefined) clear();
    fail(refusal ?? LOGIN.failed);
  }, [clear, fail, hide, signedIn, value]);

  return { key, visibility, resetRequired, ...useSubmit(run) };
}
