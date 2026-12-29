import { useCallback, useState } from "react";

import { logOut } from "../data/access-api.ts";
import type { SignOutOwner } from "./shell-context.ts";

export function useSignOut(start: SignOutOwner["start"]) {
  const [failed, setFailed] = useState(false);

  const send = useCallback(async (): Promise<void> => {
    const run = start();

    if (run === null) return;

    setFailed(false);

    try {
      await logOut();
      run.finish();
    } catch {
      run.fail();
      setFailed(true);
    }
  }, [start]);

  return { failed, send };
}
