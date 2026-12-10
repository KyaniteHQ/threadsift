import { useId } from "react";

import type { ResetWay } from "../../src/core/contract/access-contract.ts";
import { RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { Command } from "./Command.tsx";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { logStatusOf } from "./use-log-write.ts";
import type { LogWrite } from "./use-log-write.ts";

function LogInstructions({
  log,
  writing,
  failed,
  write,
}: Readonly<{ log: LogWrite | null; writing: boolean; failed: boolean; write: () => void }>) {
  return (
    <>
      <p>{RESET.introLog}</p>
      <SwapButton
        type="button"
        secondary
        label={RESET.writeLog}
        busyLabel={RESET.writingLog}
        busy={writing}
        onClick={write}
      />
      <AssertiveNote className={failed ? "fld-err" : "vh"}>
        {failed ? RESET.writeFailed : null}
      </AssertiveNote>
      {log === null ? null : (
        <>
          <p>{logStatusOf(log)}</p>
          <p>{RESET.logWhere}</p>
          <p>{RESET.logTerminal}</p>
          <Command text={RESET.logCommand} />
        </>
      )}
    </>
  );
}

function EnvironmentInstructions({ resetCode }: Readonly<{ resetCode: string }>) {
  return (
    <>
      <p>{RESET.introEnvironment}</p>
      <ol role="list" className="gh-steps">
        <li>
          {RESET.environmentStep}
          <Command text={`OWNER_RESET_CODE=${resetCode}`} />
        </li>
        <li>{RESET.thenReset}</li>
      </ol>
      <p className="fld-help">{RESET.environmentRemove}</p>
    </>
  );
}

function SecretInstructions({ resetCode }: Readonly<{ resetCode: string }>) {
  const copyId = useId();

  return (
    <>
      <p>{RESET.introSecret}</p>
      <ol role="list" className="gh-steps">
        <li>
          <span id={copyId}>{RESET.secretCopy}</span>
          <CopyableSecret
            value={resetCode}
            label={RESET.codeLabel}
            helpId={copyId}
            copyError={RESET.copyFailed}
          />
        </li>
        <li>{RESET.secretOpen}</li>
        <li>{RESET.secretAdd}</li>
        <li>{RESET.secretDeploy}</li>
      </ol>
      <p className="fld-help">{RESET.secretRemove}</p>
    </>
  );
}

export function ResetInstructions({
  way,
  resetCode,
  log,
  writing,
  writeFailed,
  write,
}: Readonly<{
  way: ResetWay;
  resetCode: string | null;
  log: LogWrite | null;
  writing: boolean;
  writeFailed: boolean;
  write: () => void;
}>) {
  if (way === "log") {
    return <LogInstructions log={log} writing={writing} failed={writeFailed} write={write} />;
  }

  if (resetCode === null) return null;

  return way === "secret" ? (
    <SecretInstructions resetCode={resetCode} />
  ) : (
    <EnvironmentInstructions resetCode={resetCode} />
  );
}
