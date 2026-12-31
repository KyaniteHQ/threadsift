import { useCallback, useEffect } from "react";

import { PASSKEY_CHALLENGE_MS } from "../../../src/core/contract/passkey-wire.ts";
import { signInWithPasskey } from "../data/passkey-api.ts";
import { browserCan, stopWaiting } from "../data/passkey-browser.ts";

const ASKED_AGAIN_MS = PASSKEY_CHALLENGE_MS - 30_000;

export type SignInEnd = Awaited<ReturnType<typeof signInWithPasskey>>["kind"];

export function usePasskeyAutofill(ended: (kind: SignInEnd) => void) {
  const wait = useCallback(async () => {
    if (!(await browserCan("conditionalGet"))) return;

    const { kind } = await signInWithPasskey("autofill");
    if (kind !== "stopped" && kind !== "failed") ended(kind);
  }, [ended]);

  useEffect(() => {
    void wait();
    const timer = window.setInterval(() => void wait(), ASKED_AGAIN_MS);

    return () => {
      window.clearInterval(timer);
      stopWaiting("autofill");
    };
  }, [wait]);

  return wait;
}
