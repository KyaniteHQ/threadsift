import { useCallback } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { MenuAction } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";
import { useSignOut } from "./use-sign-out.ts";

export function SignOut() {
  const { running, start } = useShell().signOut;
  const { failed, send } = useSignOut(start);

  const press = useCallback(() => {
    void send();
  }, [send]);

  return (
    <>
      <MenuAction run={press} staysOpen>
        {running ? SETTINGS.signingOut : SETTINGS.signOut}
      </MenuAction>
      <div className="px-s4">
        <Alert text={failed ? SETTINGS.signOutFailed : null} />
      </div>
    </>
  );
}
