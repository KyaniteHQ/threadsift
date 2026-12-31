import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { DoorTitle } from "./AuthShell.tsx";
import { MAIN_BUTTON_CLASS } from "./button-class.ts";
import { FORM_CLASS, NOTE_CLASS, PROBLEM_CLASS } from "./form-class.ts";
import { ResetBack } from "./ResetBack.tsx";
import type { Countdown } from "./use-countdown.ts";

export function CountdownLine({
  id,
  countdown,
}: Readonly<{ id: string; countdown: Countdown | null }>) {
  return countdown === null ? null : (
    <p id={id} className={countdown.phase === "warning" ? PROBLEM_CLASS : NOTE_CLASS}>
      {countdown.phase === "ended" ? null : countdown.text}
    </p>
  );
}

export function KeyNotActivated({
  reason,
  restart,
}: Readonly<{ reason: string; restart: () => void }>) {
  const titleId = useId();
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button);

  return (
    <section className={FORM_CLASS} aria-labelledby={titleId}>
      <DoorTitle id={titleId}>{OWNER_KEY.overTitle}</DoorTitle>
      <p className="text-body">{reason}</p>
      <button ref={button} type="button" className={MAIN_BUTTON_CLASS} onClick={restart}>
        {RESET.writeNew}
      </button>
      <ResetBack />
    </section>
  );
}
