import { useId } from "react";

import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import { RESET } from "../base/access-text.ts";
import { Command } from "../kit/Command.tsx";
import { CopyableSecret } from "../kit/CopyableSecret.tsx";

function EnvironmentInstructions({ resetCode }: Readonly<{ resetCode: string }>) {
  return (
    <>
      <p>{RESET.introEnvironment}</p>
      <p>{RESET.environmentStep}</p>
      <Command text={`OWNER_RESET_CODE=${resetCode}`} />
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

export function GeneratedCodeInstructions({
  way,
  resetCode,
}: Readonly<{ way: ConfigHome; resetCode: string }>) {
  return way === "secret" ? (
    <SecretInstructions resetCode={resetCode} />
  ) : (
    <EnvironmentInstructions resetCode={resetCode} />
  );
}
