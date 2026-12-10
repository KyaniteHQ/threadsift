import { useId } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";

export const CODE_INPUT = {
  name: "reset-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

export function ResetFrame({
  onSubmit,
  children,
}: Readonly<{ onSubmit: (event: SubmitEvent<HTMLFormElement>) => void; children: ReactNode }>) {
  const titleId = useId();

  return (
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <h1 id={titleId} className="auth-title">
        {RESET.heading}
      </h1>
      {children}
      <InternalLink className="btn btn-plain btn-flush" to={LIBRARY_PATH}>
        {RESET.back}
      </InternalLink>
    </form>
  );
}

export function ResetChoices({
  revokeBox,
  disabled,
}: Readonly<{ revokeBox: React.RefObject<HTMLInputElement | null>; disabled: boolean }>) {
  return (
    <>
      <p className="fld-help">{RESET.effect}</p>
      <label className="tok-scope-name">
        <input type="checkbox" ref={revokeBox} disabled={disabled} />
        {RESET.resetRevoke}
      </label>
    </>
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
      <AssertiveNote className={notice === null ? "vh" : "fld-err"}>{notice}</AssertiveNote>
    </>
  );
}
