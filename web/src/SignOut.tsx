import { useCallback, useId, useRef, useState } from "react";

import { logOut } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { MenuAction } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";
import { askAgain, lossText } from "./sign-out-ask.ts";
import type { UnsavedNotes } from "./unsaved-notes.ts";
import { useFocusOnMount, useGuard } from "./use-form.ts";

type Ask =
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "asking"; unsaved: UnsavedNotes }>
  | Readonly<{ kind: "cancelled" }>
  | Readonly<{ kind: "failed" }>;

const READY: Ask = { kind: "ready" };

function useSignOut() {
  const { startSignOut } = useShell();
  const [ask, setAsk] = useState<Ask>(READY);
  const { guard } = useGuard();

  const send = useCallback(
    (asked: UnsavedNotes) => {
      guard(async () => {
        const unsaved = await askAgain(asked);

        if (unsaved !== null) {
          setAsk({ kind: "asking", unsaved });

          return;
        }

        const finish: () => void = startSignOut();

        setAsk(READY);
        logOut().then(finish, () => {
          setAsk({ kind: "failed" });
        });
      });
    },
    [guard, startSignOut],
  );

  return { ask, setAsk, send };
}

function Asked({
  unsaved,
  confirm,
  cancel,
}: Readonly<{ unsaved: UnsavedNotes; confirm: () => void; cancel: () => void }>) {
  const sentenceId = useId();
  const cancelButton = useRef<HTMLDivElement>(null);

  useFocusOnMount(cancelButton);

  return (
    <>
      <output id={sentenceId} className="block px-s5 text-body">
        {lossText(unsaved)}
      </output>
      <MenuAction run={confirm} staysOpen describedBy={sentenceId}>
        {SETTINGS.signOut}
      </MenuAction>
      <MenuAction ref={cancelButton} run={cancel} staysOpen describedBy={sentenceId}>
        {SETTINGS.cancel}
      </MenuAction>
    </>
  );
}

export function SignOut() {
  const { ask, setAsk, send } = useSignOut();
  const signOut = useRef<HTMLDivElement>(null);

  const press = useCallback(() => {
    send(0);
  }, [send]);
  const confirm = useCallback(() => {
    if (ask.kind === "asking") {
      send(ask.unsaved);
    }
  }, [ask, send]);
  const cancel = useCallback(() => {
    setAsk({ kind: "cancelled" });
  }, [setAsk]);

  useFocusOnMount(signOut, ask.kind === "cancelled");

  if (ask.kind === "asking") {
    return <Asked unsaved={ask.unsaved} confirm={confirm} cancel={cancel} />;
  }

  return (
    <>
      <MenuAction ref={signOut} run={press} staysOpen>
        {SETTINGS.signOut}
      </MenuAction>
      <div className="px-s4">
        <Alert text={ask.kind === "failed" ? SETTINGS.signOutFailed : null} />
      </div>
    </>
  );
}
