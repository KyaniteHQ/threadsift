import { useCallback, useState } from "react";

import { logOutEveryBrowser } from "./access-api.ts";
import { LOGIN, SETTINGS } from "./access-text.ts";
import { ConfirmAccessAction } from "./ConfirmAccessAction.tsx";
import { plural } from "./plural.ts";
import { useShell } from "./shell-context.ts";
import { askAgain, lossText } from "./sign-out-ask.ts";
import { countUnsavedNotes } from "./unsaved-notes.ts";
import type { UnsavedNotes } from "./unsaved-notes.ts";

export function SignOutAll() {
  const { startSignOut } = useShell();
  const [asked, setAsked] = useState<UnsavedNotes>(0);
  const prepare = useCallback(async () => {
    setAsked(await countUnsavedNotes());
  }, []);
  const endSessions = useCallback(async () => {
    const now = await askAgain(asked);

    if (now !== null) {
      setAsked(now);

      return "changed" as const;
    }

    const finish = startSignOut();
    const result = await logOutEveryBrowser();

    finish(result === "expired" ? LOGIN.signOutAllExpired : undefined);

    return "done" as const;
  }, [asked, startSignOut]);

  return (
    <ConfirmAccessAction
      label={SETTINGS.signOutAll}
      question={asked === 0 ? SETTINGS.signOutAsk : `${SETTINGS.signOutAsk} ${lossText(asked)}`}
      busyLabel={SETTINGS.signingOut}
      failure={SETTINGS.signOutAllFailed}
      act={endSessions}
      prepare={prepare}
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
