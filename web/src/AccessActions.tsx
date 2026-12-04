import { useCallback, useState } from "react";

import { logOut } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { ConfirmAccessAction } from "./ConfirmAccessAction.tsx";
import { plural } from "./plural.ts";
import { useShell } from "./shell-context.ts";

export function SignOutAll() {
  const { signedOut } = useShell();
  const endSessions = useCallback(async () => {
    await logOut(true);
    signedOut();
  }, [signedOut]);
  return (
    <ConfirmAccessAction
      label={SETTINGS.signOutAll}
      question={SETTINGS.signOutAsk}
      busyLabel={SETTINGS.signingOut}
      failure={SETTINGS.signOutFailed}
      act={endSessions}
    />
  );
}

export function RevokeAll({ count, act }: Readonly<{ count: number; act: () => Promise<void> }>) {
  const [revoked, setRevoked] = useState(false);
  if (revoked && count > 0) setRevoked(false);
  const revoke = useCallback(async () => {
    await act();
    setRevoked(true);
  }, [act]);

  return (
    <>
      {count === 0 ? null : (
        <ConfirmAccessAction
          label={SETTINGS.revokeAll}
          question={plural(count, SETTINGS.revokeOneAsk, SETTINGS.revokeManyAsk)}
          busyLabel={SETTINGS.revoking}
          failure={SETTINGS.revokeAllFailed}
          act={revoke}
        />
      )}
      <output>{revoked && count === 0 ? SETTINGS.revokedAll : ""}</output>
    </>
  );
}
