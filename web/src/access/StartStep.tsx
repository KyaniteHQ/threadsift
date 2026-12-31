import { useId, useRef } from "react";

import { SETUP } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { DoorTitle } from "../kit/AuthShell.tsx";
import { MAIN_BUTTON_CLASS, PLAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { FORM_CLASS, NOTE_CLASS } from "../kit/form-class.ts";

export function StartStep({
  startEmpty,
  startRestore,
}: Readonly<{ startEmpty: () => void; startRestore: () => void }>) {
  const titleId = useId();
  const helpId = useId();
  const first = useRef<HTMLButtonElement>(null);

  useFocusOnMount(first);

  return (
    <section className={FORM_CLASS} aria-labelledby={titleId}>
      <DoorTitle id={titleId}>{SETUP.startTitle}</DoorTitle>
      <button ref={first} type="button" className={MAIN_BUTTON_CLASS} onClick={startEmpty}>
        {SETUP.startEmpty}
      </button>
      <button
        type="button"
        className={PLAIN_BUTTON_CLASS}
        aria-describedby={helpId}
        onClick={startRestore}
      >
        {SETUP.startRestore}
      </button>
      <p id={helpId} className={NOTE_CLASS}>
        {SETUP.startRestoreHelp}
      </p>
    </section>
  );
}
