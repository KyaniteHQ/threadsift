import type { VerifiedDigest } from "../../../src/core/contract/ai-settings-contract.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { SETTING_NOTE } from "../kit/SettingParts.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import type { useAiForm } from "./use-ai-form.ts";

function DigestResult({ digest }: Readonly<{ digest: Readonly<VerifiedDigest> }>) {
  return (
    <div className="flex max-w-measure-read flex-col gap-s2 text-read leading-text wrap-anywhere">
      <h3 lang={UNKNOWN_LANGUAGE} className="m-0 font-display text-h3 leading-heading font-heading">
        {digest.title}
      </h3>
      <p className={SETTING_NOTE}>{[digest.topic, ...digest.tags].join(", ")}</p>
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
