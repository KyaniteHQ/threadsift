import type { Digest } from "../../../src/core/contract/digest-schema.ts";
import { keyed } from "../base/keyed.ts";
import { SETTING_NOTE } from "../kit/SettingParts.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import type { useAiForm } from "./use-ai-form.ts";

function DigestResult({ digest }: Readonly<{ digest: Readonly<Digest> }>) {
  return (
    <div className="flex max-w-measure-read flex-col gap-s2 text-read leading-text wrap-anywhere">
      <h3 className="m-0 font-display text-h3 leading-heading font-heading">{digest.title}</h3>
      <p className={SETTING_NOTE}>{[digest.topic, ...digest.tags].join(", ")}</p>
      <p className="m-0">{digest.summary}</p>
      <ul role="list" className="m-0 ps-s5">
        {keyed(digest.keyPoints).map(({ key, text }) => (
          <li key={key}>{text}</li>
        ))}
      </ul>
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
