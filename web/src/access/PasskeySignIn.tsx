import { useCallback, useRef, useState } from "react";

import { PASSKEY } from "../base/access-text.ts";
import { useFocusOnMount, useGuard } from "../base/use-form.ts";
import { signInWithPasskey } from "../data/passkey-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { FORM_CLASS } from "../kit/form-class.ts";
import { SwapButton } from "../kit/SwapButton.tsx";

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
    <div className={FORM_CLASS}>
      <SwapButton
        ref={button}
        icon="key"
        label={PASSKEY.signIn}
        busyLabel={PASSKEY.signingIn}
        busy={busy}
        wide
        onClick={press}
      />
      <Alert text={problem} />
    </div>
  );
}
