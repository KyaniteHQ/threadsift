import { useCallback } from "react";

import { logOutEveryBrowser } from "./access-api.ts";
import { LOGIN, SETTINGS } from "./access-text.ts";
import { ConfirmAccessAction } from "./ConfirmAccessAction.tsx";
import { plural } from "./plural.ts";
import { useShell } from "./shell-context.ts";

export function SignOutAll() {
  const { startSignOut } = useShell();
  const endSessions = useCallback(async () => {
    const finish = startSignOut();
    const result = await logOutEveryBrowser();
    finish(result === "expired" ? LOGIN.signOutAllExpired : undefined);
  }, [startSignOut]);
  return (
    <ConfirmAccessAction
      label={SETTINGS.signOutAll}
      question={SETTINGS.signOutAsk}
      busyLabel={SETTINGS.signingOut}
      failure={SETTINGS.signOutAllFailed}
      act={endSessions}
    />
  );
}

export function RevokeAll({
  count,
  act,
}: Readonly<{ count: number; act: () => Promise<"done" | "changed"> }>) {
  return (
    <ConfirmAccessAction
      label={SETTINGS.revokeAll}
      question={plural(count, SETTINGS.revokeOneAsk, SETTINGS.revokeManyAsk)}
      busyLabel={SETTINGS.revoking}
      failure={SETTINGS.revokeAllFailed}
      act={act}
    />
  );
}
