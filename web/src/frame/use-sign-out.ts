import { useCallback, useState } from "react";

import { useGuard } from "../base/use-form.ts";
import { logOut } from "../data/access-api.ts";
import type { UnsavedNotes } from "../data/unsaved-notes.ts";
import type { SignOutOwner } from "./shell-context.ts";
import { useRecount } from "./sign-out-ask.ts";

export type Ask =
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "asking"; unsaved: UnsavedNotes }>
  | Readonly<{ kind: "cancelled" }>
  | Readonly<{ kind: "failed" }>;

export const READY: Ask = { kind: "ready" };

export function useSignOut({ running, start }: Readonly<SignOutOwner>) {
  const [ask, setAsk] = useState<Ask>(READY);
  const { busy, guard } = useGuard();
  const { recount, cancel: voidRecount } = useRecount();

  const send = useCallback(
    (asked: UnsavedNotes) => {
      if (running) return;

      guard(async () => {
        const recounted = await recount(asked);

        if (recounted.kind === "void") return;

        if (recounted.kind === "more") {
          setAsk({ kind: "asking", unsaved: recounted.unsaved });

          return;
        }

        const run = start();

        if (run === null) return;

        setAsk(READY);

        try {
          await logOut();
          run.finish();
        } catch {
          run.fail();
          setAsk({ kind: "failed" });
        }
      });
    },
    [guard, recount, running, start],
  );

  const cancel = useCallback(() => {
    voidRecount();
    setAsk({ kind: "cancelled" });
  }, [voidRecount]);

  return { ask, send, cancel, busy: busy || running };
}
