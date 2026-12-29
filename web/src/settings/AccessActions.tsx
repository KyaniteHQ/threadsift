import { useCallback } from "react";

import { LOGIN, SETTINGS } from "../base/access-text.ts";
import { plural } from "../base/plural.ts";
import { logOutEveryBrowser } from "../data/access-api.ts";
import { useShell } from "../frame/shell-context.ts";
import { ConfirmAccessAction } from "./ConfirmAccessAction.tsx";

export function SignOutAll() {
  const { start } = useShell().signOut;
  const endSessions = useCallback(async () => {
    const run = start();

    if (run === null) throw new Error("A sign-out is already running");

    const result = await logOutEveryBrowser().catch(() => null);

    if (result === null) {
      run.fail();

      throw new Error("Signing out of every browser was not confirmed");
    }

    run.finish(result === "expired" ? LOGIN.signOutAllExpired : undefined);
  }, [start]);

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
