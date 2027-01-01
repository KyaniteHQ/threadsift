import { useId, useRef } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { RESET } from "../base/access-text.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { keyed } from "../base/keyed.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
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
          <span key={key} className="stamp">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function ResetBack() {
  return (
    <InternalLink className="btn btn-quiet" to={LIBRARY_PATH}>
      {RESET.back}
    </InternalLink>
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
      <h1 id={titleId} ref={title} tabIndex={-1} className="door-title">
        {RESET.heading}
      </h1>
      {children}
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
  const id = useId();

  return (
    <div>
      <label className="tok-scope-name" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          ref={revokeBox}
          defaultChecked={defaultChecked}
          disabled={disabled}
          aria-describedby={`${id}-effect`}
        />
        {RESET.resetRevoke}
      </label>
      <p id={`${id}-effect`} className="fld-help">
        {RESET.effect}
      </p>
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
      <div className="acts">
        <SwapButton label={RESET.button} busyLabel={busyLabel} busy={busy} />
        <ResetBack />
      </div>
      <AssertiveNote className="fld-err min-h-[1lh]">{notice}</AssertiveNote>
    </>
  );
}
