import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import { RESET } from "../base/access-text.ts";
import { Copyable } from "../kit/Copyable.tsx";
import { NOTE_CLASS } from "../kit/form-class.ts";

function EnvironmentInstructions({ resetCode }: Readonly<{ resetCode: string }>) {
  return (
    <>
      <p>{RESET.introEnvironment}</p>
      <p>{RESET.environmentStep}</p>
      <Copyable label={RESET.environmentLine} value={`OWNER_RESET_CODE=${resetCode}`} />
      <p className={NOTE_CLASS}>{RESET.environmentRemove}</p>
    </>
  );
}

function SecretInstructions({ resetCode }: Readonly<{ resetCode: string }>) {
  return (
    <>
      <p>{RESET.introSecret}</p>
      <ol className="grid list-decimal gap-3 ps-5 marker:font-ctl">
        <li>
          {RESET.secretCopy}
          <div className="mt-2">
            <Copyable label={RESET.codeLabel} value={resetCode} />
          </div>
        </li>
        <li>{RESET.secretOpen}</li>
        <li>{RESET.secretAdd}</li>
        <li>{RESET.secretDeploy}</li>
      </ol>
      <p className={NOTE_CLASS}>{RESET.secretRemove}</p>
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
