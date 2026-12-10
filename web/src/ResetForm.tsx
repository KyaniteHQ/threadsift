import { useId } from "react";

import type { ResetWay } from "../../src/core/contract/access-contract.ts";
import { RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { FormField } from "./FormField.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { ResetInstructions } from "./ResetInstructions.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";
import type { ResetState } from "./use-reset.ts";

const CODE_INPUT = {
  name: "reset-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

function ResetChoices({ reset }: Readonly<{ reset: ResetState }>) {
  return (
    <>
      <p className="fld-help">{RESET.effect}</p>
      <label className="tok-scope-name">
        <input type="checkbox" ref={reset.revokeBox} disabled={reset.busy} />
        {RESET.resetRevoke}
      </label>
    </>
  );
}

function BackLink({ disabled }: Readonly<{ disabled: boolean }>) {
  return disabled ? (
    <button type="button" className="btn btn-plain btn-flush" disabled>
      {RESET.back}
    </button>
  ) : (
    <InternalLink className="btn btn-plain btn-flush" to={LIBRARY_PATH}>
      {RESET.back}
    </InternalLink>
  );
}

export function ResetForm({ way, reset }: Readonly<{ way: ResetWay; reset: ResetState }>) {
  const titleId = useId();
  const ready = way !== "log" || reset.log !== null;

  return (
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={reset.onSubmit}>
      <h1 id={titleId} className="auth-title">
        {RESET.heading}
      </h1>
      <ResetInstructions
        way={way}
        resetCode={reset.resetCode}
        log={reset.log}
        writing={reset.writing}
        writeFailed={reset.writeFailed}
        write={reset.write}
      />
      {way === "log" && ready ? (
        <FormField field={reset.code} label={RESET.codeLabel} kind={CODE_INPUT} />
      ) : null}
      {ready ? <ResetChoices reset={reset} /> : null}
      {ready ? (
        <SwapButton
          label={RESET.button}
          busyLabel={way === "secret" ? RESET.secretWaiting : RESET.resetting}
          busy={reset.busy}
        />
      ) : null}
      <AssertiveNote className={reset.notice === null ? "vh" : "fld-err"}>
        {reset.notice}
      </AssertiveNote>
      <BackLink disabled={reset.busy && !reset.waiting} />
    </form>
  );
}
