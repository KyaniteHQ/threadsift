import { RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { Command } from "./Command.tsx";
import { FormField } from "./FormField.tsx";
import { logStatusText } from "./reset-messages.ts";
import { CODE_INPUT, ResetChoices, ResetFrame, ResetSubmit, StampedText } from "./ResetParts.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";
import { useLogSubmit, useLogWrite } from "./use-log-reset.ts";
import type { LogWrite } from "./use-log-reset.ts";

function LogWriteSection({ write }: Readonly<{ write: LogWrite }>) {
  const { status, writing, failed } = write;

  return (
    <>
      <p>{RESET.introLog}</p>
      <SwapButton
        type="button"
        secondary
        label={RESET.writeLog}
        busyLabel={RESET.writingLog}
        busy={writing}
        onClick={write.write}
      />
      <AssertiveNote className={failed ? "fld-err" : "vh"}>
        {failed ? RESET.writeFailed : null}
      </AssertiveNote>
      {status === null ? null : (
        <>
          <p>
            <StampedText text={logStatusText(status)} />
          </p>
          <p>{RESET.logWhere}</p>
          <Command text={RESET.logCommand} />
        </>
      )}
    </>
  );
}

export function LogResetForm({ issued }: Readonly<{ issued: (ownerKey: string) => void }>) {
  const write = useLogWrite();
  const { code, revokeBox, busy, onSubmit } = useLogSubmit(issued);
  useFocusOnMount(code.ref, write.status !== null);

  return (
    <ResetFrame onSubmit={onSubmit}>
      <LogWriteSection write={write} />
      {write.status === null ? null : (
        <>
          <FormField field={code} label={RESET.codeLabel} kind={CODE_INPUT} />
          <ResetChoices revokeBox={revokeBox} disabled={busy} />
          <ResetSubmit notice={null} busy={busy} busyLabel={RESET.resetting} />
        </>
      )}
    </ResetFrame>
  );
}
