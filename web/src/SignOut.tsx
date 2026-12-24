import { useCallback, useState } from "react";

import { logOut } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { MenuAction } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";

export function SignOut() {
  const { startSignOut } = useShell();
  const [failed, setFailed] = useState(false);

  const press = useCallback(() => {
    const finish: () => void = startSignOut();
    setFailed(false);
    logOut().then(finish, () => {
      setFailed(true);
    });
  }, [startSignOut]);

  return (
    <>
      <MenuAction run={press} staysOpen>
        {SETTINGS.signOut}
      </MenuAction>
      <div className="px-s4">
        <Alert text={failed ? SETTINGS.signOutFailed : null} />
      </div>
    </>
  );
}
