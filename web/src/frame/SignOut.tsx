import { useCallback, useEffect } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { MenuAction } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";
import { useSignOut } from "./use-sign-out.ts";

export function SignOut() {
  const { signOut, announce } = useShell();
  const { running, start } = signOut;
  const { failed, send } = useSignOut(start);

  useEffect(() => {
    announce(failed ? SETTINGS.signOutFailed : "");
  }, [announce, failed]);

  const press = useCallback(() => {
    void send();
  }, [send]);

  return (
    <>
      <MenuAction run={press} staysOpen>
        {running ? SETTINGS.signingOut : SETTINGS.signOut}
      </MenuAction>
      {failed ? (
        <p className="fld-err px-s4" aria-hidden="true">
          {SETTINGS.signOutFailed}
        </p>
      ) : null}
    </>
  );
}
