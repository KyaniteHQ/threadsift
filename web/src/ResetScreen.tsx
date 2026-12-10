import { useId } from "react";

import { OWNER_KEY, RESET } from "./access-text.ts";
import { AuthShell } from "./AuthShell.tsx";
import { FormField } from "./FormField.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { OwnerKeyReveal } from "./OwnerKeyReveal.tsx";
import { ResetInstructions } from "./ResetInstructions.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";
import { useReset } from "./use-reset.ts";

const CODE_INPUT = {
  name: "reset-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

export function ResetScreen({ signedIn }: Readonly<{ signedIn: () => void }>) {
  const { revokeBox, code, ownerKey, done, busy, onSubmit } = useReset(signedIn);
  const titleId = useId();

  return (
    <AuthShell>
      {ownerKey === null ? (
        <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
          <h1 id={titleId} className="auth-title">
            {RESET.heading}
          </h1>
          <ResetInstructions />
          <FormField field={code} label={RESET.codeLabel} kind={CODE_INPUT} />
          <label className="tok-scope-name">
            <input type="checkbox" ref={revokeBox} disabled={busy} />
            {RESET.resetRevoke}
          </label>
          <SwapButton label={RESET.button} busyLabel={RESET.resetting} busy={busy} />
          {busy ? (
            <button type="button" className="btn btn-plain btn-flush" disabled>
              {RESET.back}
            </button>
          ) : (
            <InternalLink className="btn btn-plain btn-flush" to={LIBRARY_PATH}>
              {RESET.back}
            </InternalLink>
          )}
        </form>
      ) : (
        <OwnerKeyReveal
          value={ownerKey}
          title={OWNER_KEY.changed}
          heading="h1"
          className="auth-title"
          label={RESET.done}
          done={done}
        />
      )}
    </AuthShell>
  );
}
