import { useId } from "react";

import { RESET } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { FormField } from "../kit/FormField.tsx";
import { LogWriteSection } from "./LogWriteSection.tsx";
import { CODE_INPUT, ResetChoices, ResetFrame, ResetSubmit } from "./ResetParts.tsx";
import { useLogSubmit } from "./use-log-reset.ts";
import type { IssuedReset, LogWrite } from "./use-log-reset.ts";

export function LogResetForm({
  write,
  revokeTokens,
  restarted,
  issued,
}: Readonly<{
  write: LogWrite;
  revokeTokens: boolean;
  restarted: boolean;
  issued: (reset: IssuedReset) => void;
}>) {
  const timeId = useId();
  const { code, revokes, setRevokes, busy, onSubmit } = useLogSubmit(revokeTokens, issued);
  useFocusOnMount(code.ref, write.status !== null);

  return (
    <ResetFrame onSubmit={onSubmit} focusTitle={restarted}>
      <LogWriteSection write={write} timeId={timeId} />
      {write.status === null ? null : (
        <>
          <FormField
            field={code}
            label={RESET.codeLabel}
            descriptionId={timeId}
            kind={CODE_INPUT}
          />
          <ResetChoices revokes={revokes} setRevokes={setRevokes} disabled={busy} />
          <ResetSubmit notice={null} busy={busy} busyLabel={RESET.resetting} />
        </>
      )}
    </ResetFrame>
  );
}
