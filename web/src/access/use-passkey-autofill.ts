import { useCallback, useEffect, useRef } from "react";

import { PASSKEY_CHALLENGE_MS } from "../../../src/core/contract/passkey-wire.ts";
import { signInWithPasskey } from "../data/passkey-api.ts";
import { browserCan } from "../data/passkey-browser.ts";

const ASKED_AGAIN_MS = PASSKEY_CHALLENGE_MS - 30_000;

export type SignInEnd = Awaited<ReturnType<typeof signInWithPasskey>>["kind"];

const NO_QUESTION: ReadonlySet<SignInEnd> = new Set(["no-owner", "passkey-elsewhere"]);

async function offer(page: AbortSignal, ended: (kind: SignInEnd) => void): Promise<void> {
  const { kind } = await signInWithPasskey(page);
  if (page.aborted || kind === "stopped" || kind === "not-asked") return;

  ended(kind);
  if (kind !== "ok" && !NO_QUESTION.has(kind)) await offer(page, ended);
}

export function usePasskeyAutofill(ended: (kind: SignInEnd) => void) {
  const shown = useRef<AbortSignal>(undefined);
  const wait = useCallback(async () => {
    const page = shown.current;
    if (page !== undefined && (await browserCan("conditionalGet")) === true) {
      await offer(page, ended);
    }
  }, [ended]);

  useEffect(() => {
    const page = new AbortController();
    shown.current = page.signal;
    void wait();
    const timer = window.setInterval(() => void wait(), ASKED_AGAIN_MS);

    return () => {
      window.clearInterval(timer);
      page.abort();
    };
  }, [wait]);

  return wait;
}
