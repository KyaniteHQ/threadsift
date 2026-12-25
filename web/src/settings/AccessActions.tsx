import { useCallback, useState } from "react";

import { LOGIN, SETTINGS } from "../base/access-text.ts";
import { plural } from "../base/plural.ts";
import { logOutEveryBrowser } from "../data/access-api.ts";
import { countUnsavedNotes } from "../data/unsaved-notes.ts";
import type { UnsavedNotes } from "../data/unsaved-notes.ts";
import { useShell } from "../frame/shell-context.ts";
import { lossText, useRecount } from "../frame/sign-out-ask.ts";
import { ConfirmAccessAction } from "../kit/ConfirmAccessAction.tsx";

export function SignOutAll() {
  const { signOut } = useShell();
  const { recount } = useRecount();
  const [asked, setAsked] = useState<UnsavedNotes>(0);
  const prepare = useCallback(async () => {
    setAsked(await countUnsavedNotes());
  }, []);
  const endSessions = useCallback(async () => {
    if (signOut.running) throw new Error("A sign-out is already running");

    const recounted = await recount(asked);

    if (recounted.kind === "void") return "changed" as const;

    if (recounted.kind === "more") {
      setAsked(recounted.unsaved);

      return "changed" as const;
    }

    const run = signOut.start();

    if (run === null) throw new Error("A sign-out is already running");

    const result = await logOutEveryBrowser().catch(() => null);

    if (result === null) {
      run.fail();

      throw new Error("Signing out of every browser was not confirmed");
    }

    run.finish(result === "expired" ? LOGIN.signOutAllExpired : undefined);

    return "done" as const;
  }, [asked, recount, signOut]);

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
