import type { ComponentProps, MouseEventHandler, Ref } from "react";

import { useInSetting } from "../base/setting-context.ts";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";

export const QUIET_BUTTON =
  "btn btn-plain min-h-form-target min-w-target justify-items-start whitespace-normal text-start border-transparent px-0 text-body font-control underline underline-offset-[0.28em] [--button-over:transparent] hover:decoration-2";

export const DANGER_BUTTON =
  "btn min-h-form-target whitespace-normal border-warn px-s5 text-body font-control text-warn";

export const MAIN_BUTTON =
  "btn btn-acc min-h-form-target whitespace-normal px-s5 text-body font-control";

export const OUTLINED_BUTTON =
  "btn min-h-form-target whitespace-normal px-s5 text-body font-control";

const SETTING_CLASS = {
  main: `${MAIN_BUTTON} swap`,
  outlined: `${OUTLINED_BUTTON} swap`,
  quiet: `${QUIET_BUTTON} swap`,
} as const;

export type ButtonTone = keyof typeof SETTING_CLASS;

const PAGE_CLASS = {
  main: "btn btn-acc swap whitespace-normal",
  outlined: "btn swap whitespace-normal",
  quiet: "btn btn-quiet swap whitespace-normal",
} as const satisfies Record<ButtonTone, string>;

function Labels({
  label,
  busyLabel,
  busy,
  narrow,
}: Readonly<{ label: string; busyLabel: string; busy: boolean; narrow: boolean }>) {
  const working = narrow ? (
    <span className="justify-self-center">
      {busy ? <Icon name="spin" className="ic ic-s spin" /> : null}
      <span className="vh">{busy ? busyLabel : null}</span>
    </span>
  ) : (
    <span className={busy ? undefined : "swap-off"}>
      <Icon name="spin" className="ic ic-s spin" />
      {busyLabel}
    </span>
  );

  return (
    <>
      <span className={busy ? "swap-off" : undefined}>{label}</span>
      {working}
    </>
  );
}

export function SwapButton({
  ref,
  label,
  busyLabel,
  busy,
  blocked = false,
  type = "submit",
  onClick,
  tone = "main",
  describedBy,
  reason,
}: Pick<ComponentProps<typeof Labels>, "label" | "busyLabel" | "busy"> &
  Readonly<{
    ref?: Ref<HTMLButtonElement>;
    blocked?: boolean;
    type?: "submit" | "button";
    onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
    tone?: ButtonTone | undefined;
    describedBy?: string | undefined;
    reason?: string | undefined;
  }>) {
  const inSetting = useInSetting();
  const button = (
    <button
      ref={ref}
      type={type === "button" ? "button" : "submit"}
      className={(inSetting ? SETTING_CLASS : PAGE_CLASS)[tone]}
      onClick={onClick}
      aria-disabled={busy || blocked ? true : undefined}
      aria-describedby={describedBy}
      formNoValidate={blocked && type === "submit" ? true : undefined}
    >
      <Labels
        label={label}
        busyLabel={busyLabel}
        busy={busy}
        narrow={inSetting && tone === "quiet"}
      />
    </button>
  );

  return inSetting ? (
    <Tooltip text={reason ?? ""} disabled={reason === undefined} help>
      {button}
    </Tooltip>
  ) : (
    button
  );
}
