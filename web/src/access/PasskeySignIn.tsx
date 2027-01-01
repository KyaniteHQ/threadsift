import { useCallback, useState } from "react";

import { LOGIN, PASSKEY } from "../base/access-text.ts";
import { useGuard } from "../base/use-form.ts";
import { signInWithPasskey } from "../data/passkey-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { usePasskeyAutofill } from "./use-passkey-autofill.ts";
import type { SignInEnd } from "./use-passkey-autofill.ts";

const PROBLEMS: Readonly<Partial<Record<SignInEnd, string>>> = {
  "passkey-unknown": PASSKEY.unknown,
  "passkey-removed": PASSKEY.unknown,
  stopped: PASSKEY.stopped,
  "not-asked": LOGIN.failed,
  failed: LOGIN.failed,
};

export function PasskeySignIn({ signedIn }: Readonly<{ signedIn: () => void }>) {
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, guard } = useGuard();
  const ended = useCallback(
    (kind: SignInEnd) => {
      if (kind === "ok") signedIn();
      else setProblem(PROBLEMS[kind] ?? PASSKEY.refused);
    },
    [signedIn],
  );
  const wait = usePasskeyAutofill(ended);
  const press = useCallback(() => {
    guard(async () => {
      setProblem(null);
      const { kind } = await signInWithPasskey();
      ended(kind);
      if (kind !== "ok") void wait();
    });
  }, [ended, guard, wait]);

  return (
    <div className="stack">
      <SwapButton
        type="button"
        label={PASSKEY.signIn}
        busyLabel={PASSKEY.signingIn}
        busy={busy}
        onClick={press}
      />
      <Alert text={problem} />
    </div>
  );
}
