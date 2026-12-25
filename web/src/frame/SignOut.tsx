import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import type { UnsavedNotes } from "../data/unsaved-notes.ts";
import { Alert } from "../kit/Alert.tsx";
import { MenuAction } from "./Menu.tsx";
import { useShell } from "./shell-context.ts";
import { lossText } from "./sign-out-ask.ts";
import { useSignOut } from "./use-sign-out.ts";

function Asked({
  unsaved,
  busy,
  confirm,
  cancel,
}: Readonly<{ unsaved: UnsavedNotes; busy: boolean; confirm: () => void; cancel: () => void }>) {
  const sentenceId = useId();
  const cancelButton = useRef<HTMLDivElement>(null);

  useFocusOnMount(cancelButton);

  return (
    <>
      <div id={sentenceId} className="block px-s5 text-body">
        {lossText(unsaved)}
      </div>
      <MenuAction run={confirm} staysOpen describedBy={sentenceId}>
        {busy ? SETTINGS.signingOut : SETTINGS.signOut}
      </MenuAction>
      <MenuAction ref={cancelButton} run={cancel} staysOpen describedBy={sentenceId}>
        {SETTINGS.cancel}
      </MenuAction>
    </>
  );
}

export function SignOut() {
  const { signOut: owner } = useShell();
  const { ask, send, cancel, busy } = useSignOut(owner);
  const signOut = useRef<HTMLDivElement>(null);

  const press = useCallback(() => {
    send(0);
  }, [send]);
  const confirm = useCallback(() => {
    if (ask.kind === "asking") {
      send(ask.unsaved);
    }
  }, [ask, send]);

  useFocusOnMount(signOut, ask.kind === "cancelled");

  if (ask.kind === "asking") {
    return <Asked unsaved={ask.unsaved} busy={busy} confirm={confirm} cancel={cancel} />;
  }

  return (
    <>
      <MenuAction ref={signOut} run={press} staysOpen>
        {busy ? SETTINGS.signingOut : SETTINGS.signOut}
      </MenuAction>
      <div className="px-s4">
        <Alert text={ask.kind === "failed" ? SETTINGS.signOutFailed : null} />
      </div>
    </>
  );
}
