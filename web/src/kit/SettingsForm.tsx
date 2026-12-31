import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { BUTTONS_CLASS } from "./button-class.ts";
import { FORM_CLASS, NOTE_CLASS, PROBLEM_CLASS } from "./form-class.ts";
import { SendingContext } from "./sending-context.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SwapButton } from "./SwapButton.tsx";
import type { ActionButton, Outcome } from "./use-settings-action.ts";

export function SettingsForm({
  action,
  busy,
  noValidate,
  submit,
  children,
}: Readonly<{
  action: string;
  busy: boolean;
  noValidate?: true;
  submit: () => void;
  children: ReactNode;
}>) {
  const onSubmit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      submit();
    },
    [submit],
  );

  return (
    <form
      method="post"
      action={action}
      className={FORM_CLASS}
      onSubmit={onSubmit}
      aria-busy={busy}
      noValidate={noValidate}
    >
      <SendingContext value={busy}>{children}</SendingContext>
    </form>
  );
}

function useKeptFocus(running: string | null) {
  const group = useRef<HTMLDivElement>(null);
  const held = useRef(false);

  useLayoutEffect(() => {
    if (running !== null) {
      held.current = group.current?.contains(document.activeElement) === true;
    } else if (held.current) {
      held.current = false;
      if (document.activeElement === document.body) {
        group.current?.querySelector("button")?.focus();
      }
    }
  });

  return group;
}

export function SettingsActions<Action extends string>({
  running,
  buttons,
}: Readonly<{
  running: Action | null;
  buttons: ReadonlyArray<ActionButton<Action>>;
}>) {
  const id = useId();
  const group = useKeptFocus(running);

  return (
    <>
      <div ref={group} className={BUTTONS_CLASS}>
        {buttons.map(({ action, label, busyLabel, blocked, reason, reasonId, onClick, tone }) => (
          <SwapButton
            key={action}
            label={label}
            busyLabel={busyLabel}
            busy={running === action}
            blocked={running !== null || blocked}
            onClick={onClick}
            tone={tone}
            describedBy={reason === undefined ? reasonId : `${id}-${action}`}
          />
        ))}
      </div>
      {buttons.map(({ action, reason }) =>
        reason === undefined ? null : (
          <p key={action} id={`${id}-${action}`} className={NOTE_CLASS}>
            {reason}
          </p>
        ),
      )}
    </>
  );
}

function usePresses(outcome: Outcome | null): number {
  const [seen, setSeen] = useState({ outcome, presses: 0 });

  if (seen.outcome === outcome) return seen.presses;

  setSeen({ outcome, presses: seen.presses + 1 });

  return seen.presses + 1;
}

export function SettingsResult({ outcome }: Readonly<{ outcome: Outcome | null }>) {
  const presses = usePresses(outcome);
  const failed = outcome?.kind === "error";
  return (
    <SequencedAnnouncement
      press={presses}
      phase="result"
      text={outcome?.text ?? ""}
      failed={failed}
    >
      {(announced) =>
        outcome === null ? null : (
          <p className={failed ? PROBLEM_CLASS : "text-meta"} aria-hidden={announced || undefined}>
            {outcome.text}
          </p>
        )
      }
    </SequencedAnnouncement>
  );
}
