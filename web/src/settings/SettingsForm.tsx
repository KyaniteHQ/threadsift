import { useCallback, useId, useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { useInSetting } from "../base/setting-context.ts";
import { joined } from "../kit/FormField.tsx";
import { HelpTip } from "../kit/HelpTip.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SequencedAnnouncement } from "../kit/SequencedAnnouncement.tsx";
import { SETTING_ACTIONS, SETTING_FORM } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import type { ActionButton, Outcome } from "../kit/use-settings-action.ts";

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
      className={useInSetting() ? SETTING_FORM : "stack ai-form"}
      onSubmit={onSubmit}
      aria-busy={busy}
      noValidate={noValidate}
    >
      <SendingContext value={busy}>{children}</SendingContext>
    </form>
  );
}

function ActionControl<Action extends string>({
  button: { action, label, busyLabel, blocked, hint, reasonId, onClick, tone, tip },
  running,
  hintId,
}: Readonly<{
  button: ActionButton<Action>;
  running: Action | null;
  hintId: string | undefined;
}>) {
  const tipId = useId();

  const control = (
    <SwapButton
      label={label}
      busyLabel={busyLabel}
      busy={running === action}
      blocked={running !== null || blocked}
      type={onClick === undefined ? "submit" : "button"}
      onClick={hint === undefined ? onClick : undefined}
      tone={tone}
      describedBy={joined(hintId ?? reasonId, tip === undefined ? null : tipId)}
      reason={hint}
    />
  );

  return tip === undefined ? (
    control
  ) : (
    <span className="inline-flex items-center">
      {control}
      <HelpTip id={tipId} name={label} text={tip} />
    </span>
  );
}

export function SettingsActions<Action extends string>({
  running,
  buttons,
}: Readonly<{
  running: Action | null;
  buttons: ReadonlyArray<ActionButton<Action>>;
}>) {
  const baseId = useId();
  const inSetting = useInSetting();
  const reasons = [...new Set(buttons.flatMap(({ hint }) => (hint === undefined ? [] : [hint])))];
  const hintId = (reason: string) => `${baseId}-hint-${String(reasons.indexOf(reason))}`;

  return (
    <>
      <div className={inSetting ? SETTING_ACTIONS : "ai-actions"}>
        {buttons.map((button) => (
          <ActionControl
            key={button.action}
            button={button}
            running={running}
            hintId={button.hint === undefined ? undefined : hintId(button.hint)}
          />
        ))}
      </div>
      {reasons.map((reason) => (
        <p key={reason} id={hintId(reason)} className={inSetting ? "vh" : "fld-help"}>
          {reason}
        </p>
      ))}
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
        outcome === null ? null : failed ? (
          <p className="fld-err" aria-hidden={announced || undefined}>
            {outcome.text}
          </p>
        ) : (
          <span aria-hidden={announced || undefined}>{outcome.text}</span>
        )
      }
    </SequencedAnnouncement>
  );
}
