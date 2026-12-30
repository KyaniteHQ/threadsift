import { useCallback, useRef, useState } from "react";

import { PASSKEY } from "../base/access-text.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { signInWithPasskey } from "../data/passkey-api.ts";
import { Alert } from "../kit/Alert.tsx";

export function PasskeySignIn({ signedIn }: Readonly<{ signedIn: () => void }>) {
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, guard } = useGuard();
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button);
  const press = useCallback(() => {
    guard(async () => {
      setProblem(null);
      const { kind } = await signInWithPasskey();
      if (kind === "ok") signedIn();
      else if (kind === "passkey-unknown") setProblem(PASSKEY.unknown);
      else setProblem(kind === "stopped" ? PASSKEY.stopped : PASSKEY.refused);
    });
  }, [guard, signedIn]);

  return (
    <div className="stack">
      <button
        ref={button}
        type="button"
        className="btn btn-acc whitespace-normal"
        aria-disabled={busy}
        onClick={press}
      >
        {busy ? PASSKEY.signingIn : PASSKEY.signIn}
      </button>
      <Alert text={problem} />
    </div>
  );
}
