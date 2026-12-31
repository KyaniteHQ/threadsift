import type { MouseEventHandler, Ref } from "react";

import { DANGER_BUTTON_CLASS, MAIN_BUTTON_CLASS, PLAIN_BUTTON_CLASS } from "./button-class.ts";
import { Icon } from "./Icon.tsx";
import { SwapText } from "./SwapText.tsx";

const TONE_CLASS = {
  main: MAIN_BUTTON_CLASS,
  plain: PLAIN_BUTTON_CLASS,
  danger: DANGER_BUTTON_CLASS,
} as const;

export type ButtonTone = keyof typeof TONE_CLASS;

export function SwapButton({
  ref,
  label,
  busyLabel,
  busy,
  blocked = false,
  onClick,
  tone = "main",
  icon,
  wide = false,
  describedBy,
}: Readonly<{
  ref?: Ref<HTMLButtonElement>;
  label: string;
  busyLabel: string;
  busy: boolean;
  blocked?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  tone?: ButtonTone | undefined;
  icon?: "key";
  wide?: boolean;
  describedBy?: string | undefined;
}>) {
  return (
    <button
      ref={ref}
      type={onClick === undefined ? "submit" : "button"}
      className={wide ? `${TONE_CLASS[tone]} w-full` : TONE_CLASS[tone]}
      onClick={onClick}
      aria-disabled={busy || blocked ? true : undefined}
      aria-describedby={describedBy}
      formNoValidate={blocked && onClick === undefined ? true : undefined}
    >
      {icon === undefined ? null : <Icon name={icon} />}
      {wide ? (
        <span>{busy ? busyLabel : label}</span>
      ) : (
        <SwapText first={label} second={busyLabel} swapped={busy} />
      )}
    </button>
  );
}
