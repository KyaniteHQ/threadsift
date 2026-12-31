import { useId, useRef } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { RESET } from "../base/access-text.ts";
import { keyed } from "../base/keyed.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { DoorTitle } from "../kit/AuthShell.tsx";
import { CheckOption } from "../kit/CheckOption.tsx";
import { FORM_CLASS, NOTE_CLASS } from "../kit/form-class.ts";
import { ResetBack } from "../kit/ResetBack.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";

export const CODE_INPUT = {
  name: "reset-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

const STAMP = /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)/u;

export function StampedText({ text }: Readonly<{ text: string }>) {
  return (
    <>
      {keyed(text.split(STAMP)).map(({ key, text: part }, index) =>
        index % 2 === 1 ? (
          <span key={key} className="font-code wrap-anywhere">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function ResetFrame({
  onSubmit,
  focusTitle = false,
  children,
}: Readonly<{
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  focusTitle?: boolean;
  children: ReactNode;
}>) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(title, focusTitle);

  return (
    <form className={FORM_CLASS} method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <DoorTitle id={titleId} ref={title}>
        {RESET.heading}
      </DoorTitle>
      {children}
    </form>
  );
}

export function ResetChoices({
  revokes,
  setRevokes,
  disabled,
}: Readonly<{
  revokes: boolean;
  setRevokes: (revokes: boolean) => void;
  disabled: boolean;
}>) {
  return (
    <div>
      <CheckOption
        label={RESET.resetRevoke}
        checked={revokes}
        disabled={disabled}
        onChange={setRevokes}
      />
      <p className={NOTE_CLASS}>{RESET.effect}</p>
    </div>
  );
}

export function ResetSubmit({
  notice,
  busy,
  busyLabel,
}: Readonly<{ notice: string | null; busy: boolean; busyLabel: string }>) {
  return (
    <>
      <SwapButton label={RESET.button} busyLabel={busyLabel} busy={busy} />
      <Alert text={notice} />
      <ResetBack />
    </>
  );
}
