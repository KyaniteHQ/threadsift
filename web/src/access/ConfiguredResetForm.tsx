import { useId } from "react";

import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import { RESET } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { FormField } from "../kit/FormField.tsx";
import { GeneratedCodeInstructions } from "./ResetInstructions.tsx";
import { CODE_INPUT, ResetChoices, ResetFrame, ResetSubmit } from "./ResetParts.tsx";
import { useConfiguredReset } from "./use-configured-reset.ts";

export function ConfiguredResetForm({
  way,
  issued,
}: Readonly<{ way: ConfigHome; issued: (ownerKey: string) => void }>) {
  const reset = useConfiguredReset(way, issued);
  const { attempt, ownCode, own } = reset;
  const busy = attempt.kind !== "idle";
  const ownHelpId = useId();
  useFocusOnMount(own.ref, ownCode);

  return (
    <ResetFrame onSubmit={reset.onSubmit}>
      {ownCode ? (
        <>
          <p id={ownHelpId} className="fld-help">
            {RESET.ownHelp}
          </p>
          <FormField
            field={own}
            label={RESET.codeLabel}
            descriptionId={ownHelpId}
            kind={CODE_INPUT}
          />
        </>
      ) : (
        <GeneratedCodeInstructions way={way} resetCode={reset.generated} />
      )}
      <button
        type="button"
        className="btn btn-quiet whitespace-normal"
        disabled={busy}
        onClick={reset.toggleOwn}
      >
        {ownCode ? RESET.leaveOwn : RESET.enterOwn}
      </button>
      <ResetChoices revokeBox={reset.revokeBox} disabled={busy} />
      <ResetSubmit
        notice={attempt.kind === "idle" ? attempt.notice : null}
        busy={busy}
        busyLabel={attempt.kind === "waiting" ? RESET.secretWaiting : RESET.resetting}
      />
    </ResetFrame>
  );
}
