import { useCallback, useRef, useState } from "react";

import type { RefusalCode } from "../../src/core/contract/access-contract.ts";
import { resetOwnerKey } from "./access-api.ts";
import { RESET } from "./access-text.ts";
import { useNavigate } from "./navigate-context.ts";
import { LIBRARY_PATH } from "./routing.ts";
import { useField, useFocusOnMount, useSubmit } from "./use-form.ts";

const RESET_ERRORS: Readonly<Partial<Record<RefusalCode | "failed", string>>> = {
  "wrong-reset-code": RESET.codeWrong,
  "reset-used": RESET.used,
  "reset-missing": RESET.missing,
  "reset-short": RESET.short,
};

export function useReset(signedIn: () => void) {
  const navigate = useNavigate();
  const revokeBox = useRef<HTMLInputElement>(null);
  const code = useField();
  useFocusOnMount(code.ref);
  const [ownerKey, setOwnerKey] = useState<string | null>(null);

  const run = useCallback(async () => {
    code.fail(null);
    const result = await resetOwnerKey(code.value, revokeBox.current?.checked === true);

    if (result.kind === "ok") {
      code.clear();
      setOwnerKey(result.ownerKey);
    } else if (result.kind === "no-owner") {
      window.location.replace(LIBRARY_PATH);
    } else {
      code.fail(RESET_ERRORS[result.kind] ?? RESET.failed);
    }
  }, [code]);

  const done = useCallback(() => {
    navigate(LIBRARY_PATH);
    signedIn();
  }, [navigate, signedIn]);

  return { revokeBox, code, ownerKey, done, ...useSubmit(run) };
}
