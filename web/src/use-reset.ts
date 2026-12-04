import { useCallback, useRef, useState } from "react";

import { type Attempt, type Refusal, resetPassword } from "./access-api.ts";
import { RESET } from "./access-text.ts";
import { LENGTH_PROBLEM, checkNewPassword } from "./password-length.ts";
import { usePasswordVisibility } from "./PasswordField.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { useField, useFocusOnMount, useSubmit } from "./use-form.ts";
import { useLock } from "./use-lock.ts";

function codeMessage(result: Readonly<Refusal>): string | null {
  if (result.kind === "wrong-reset-code") {
    return RESET.codeWrong;
  }

  if (result.kind === "used") {
    return RESET.used;
  }

  if (result.kind === "unavailable") {
    return result.reason === "missing" ? RESET.missing : RESET.short;
  }

  return null;
}

export function useReset(done: () => void) {
  const revokeBox = useRef<HTMLInputElement>(null);
  const code = useField();
  useFocusOnMount(code.ref);
  const password = useField();
  const confirm = useField();
  const lock = useLock();
  const visibility = usePasswordVisibility();
  const [alert, setAlert] = useState<string | null>(null);

  const settle = useCallback(
    (result: Attempt) => {
      if (result.kind === "ok") {
        done();
      } else if (result.kind === "no-owner") {
        window.location.replace(LIBRARY_PATH);
      } else if (result.kind === "locked") {
        lock.start(result.retryAfter);
      } else if (result.kind === "password") {
        password.fail(LENGTH_PROBLEM[result.length]);
      } else {
        const message = codeMessage(result);

        if (message === null) setAlert(RESET.failed);
        else code.fail(message);
      }
    },
    [code, done, lock, password],
  );

  const run = useCallback(async () => {
    code.fail(null);
    const usable = checkNewPassword(password, confirm);
    setAlert(null);
    lock.dismiss();

    if (usable) {
      settle(await resetPassword(code.value, password.value, revokeBox.current?.checked === true));
    }
  }, [code, confirm, lock, password, settle]);

  return {
    fields: { revokeBox, code, password, confirm },
    lock,
    visibility,
    alert,
    ...useSubmit(run, lock.locked),
  };
}
