import { useCallback, useEffect, useRef, useState } from "react";

import { logOut } from "./access-api.ts";
import { askAgain } from "./sign-out-ask.ts";
import type { UnsavedNotes } from "./unsaved-notes.ts";
import { useGuard } from "./use-form.ts";

export type Ask =
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "asking"; unsaved: UnsavedNotes }>
  | Readonly<{ kind: "cancelled" }>
  | Readonly<{ kind: "failed" }>;

export const READY: Ask = { kind: "ready" };

export function useSignOut(startSignOut: () => (notice?: string) => void) {
  const [ask, setAsk] = useState<Ask>(READY);
  const { busy, guard } = useGuard();
  const open = useRef(true);

  useEffect(() => {
    open.current = true;

    return () => {
      open.current = false;
    };
  }, []);

  const send = useCallback(
    (asked: UnsavedNotes) => {
      guard(async () => {
        const unsaved = await askAgain(asked);

        if (!open.current) return;

        if (unsaved !== null) {
          setAsk({ kind: "asking", unsaved });

          return;
        }

        const finish: () => void = startSignOut();

        setAsk(READY);

        try {
          await logOut();
          finish();
        } catch {
          setAsk({ kind: "failed" });
        }
      });
    },
    [guard, startSignOut],
  );

  return { ask, setAsk, send, busy };
}
