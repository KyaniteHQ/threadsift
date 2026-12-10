import { useId, useRef } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";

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
      {text.split(STAMP).map((part, index) =>
        index % 2 === 1 ? (
          <span key={part} className="stamp">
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
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <h1 id={titleId} ref={title} tabIndex={-1} className="auth-title">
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
  defaultChecked = false,
  disabled,
}: Readonly<{
  revokeBox: React.RefObject<HTMLInputElement | null>;
  defaultChecked?: boolean;
  disabled: boolean;
}>) {
  return (
    <>
      <p className="fld-help">{RESET.effect}</p>
      <label className="tok-scope-name">
        <input
          type="checkbox"
          ref={revokeBox}
          defaultChecked={defaultChecked}
          disabled={disabled}
        />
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
