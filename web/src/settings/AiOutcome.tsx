import type { VerifiedDigest } from "../../../src/core/contract/ai-settings-contract.ts";
import { NOTE_CLASS } from "../kit/form-class.ts";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import { SMALL_TITLE_CLASS } from "../kit/title-class.ts";
import type { useAiForm } from "./use-ai-form.ts";

function DigestResult({ digest }: Readonly<{ digest: Readonly<VerifiedDigest> }>) {
  return (
    <div className="grid gap-1 wrap-anywhere">
      <h3 className={SMALL_TITLE_CLASS}>{digest.title}</h3>
      <p className={NOTE_CLASS}>{[digest.topic, ...digest.tags].join(", ")}</p>
    </div>
  );
}

export function AiOutcome({
  outcome,
}: Readonly<{ outcome: ReturnType<typeof useAiForm>["outcome"] }>) {
  return (
    <>
      <SettingsResult outcome={outcome} />
      {outcome?.kind === "ok" && outcome.digest !== undefined ? (
        <DigestResult digest={outcome.digest} />
      ) : null}
    </>
  );
}
