import { GROK_BOT_PROVIDER } from "../../../src/core/contract/ai-provider-contract.ts";
import type { AiView } from "../data/ai-api.ts";
import type { ActionButton } from "../kit/use-settings-action.ts";
import { AI_TEXT } from "./ai-text.ts";
import type { useAiForm } from "./use-ai-form.ts";

type Form = Readonly<ReturnType<typeof useAiForm>>;

export function aiButtons(
  view: AiView,
  { saveReason, verifyReason, verifyNow }: Form,
  saveReasonId: string,
): ReadonlyArray<ActionButton<"save" | "verify">> {
  const save: ActionButton<"save"> = {
    action: "save",
    label: AI_TEXT.save,
    busyLabel: AI_TEXT.saving,
    blocked: saveReason !== null,
    reasonId: saveReason === null ? undefined : saveReasonId,
  };

  if (view.settings === null) return [save];

  const explained = verifyReason !== null && verifyReason === saveReason;

  return [
    save,
    {
      action: "verify",
      label: AI_TEXT.verify,
      busyLabel:
        view.settings.provider === GROK_BOT_PROVIDER ? AI_TEXT.verifyingBot : AI_TEXT.verifying,
      blocked: verifyReason !== null,
      reason: explained ? undefined : (verifyReason ?? undefined),
      reasonId: explained ? saveReasonId : undefined,
      onClick: verifyNow,
      tone: "plain",
    },
  ];
}
