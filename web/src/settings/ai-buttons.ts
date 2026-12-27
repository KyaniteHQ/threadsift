import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { AiView } from "../data/ai-api.ts";
import { joined } from "../kit/FormField.tsx";
import type { ActionButton } from "../kit/use-settings-action.ts";
import { AI_TEXT } from "./ai-text.ts";
import type { useAiForm } from "./use-ai-form.ts";

type Form = Readonly<ReturnType<typeof useAiForm>>;

type AiAction = "save" | "verify" | "connect";

export const AI_RUNNING = {
  idle: null,
  saving: "save",
  verifying: "verify",
  waiting: "verify",
  connecting: "connect",
  leaving: "connect",
} as const satisfies Record<Form["phase"], AiAction | null>;

export interface AiIds {
  readonly saveReasonId: string;
  readonly removesId: string | null;
}

export function aiButtons(
  view: AiView,
  form: Form,
  { saveReasonId, removesId }: AiIds,
): ReadonlyArray<ActionButton<AiAction>> {
  const { saveReason, verifyReason } = form;
  const explained = verifyReason !== null && verifyReason === saveReason;
  const buttons: ReadonlyArray<ActionButton<AiAction>> = [
    {
      action: "save",
      label: AI_TEXT.save,
      busyLabel: AI_TEXT.saving,
      blocked: saveReason !== null,
      reasonId: joined(removesId, saveReason === null ? null : saveReasonId),
      tip: AI_TEXT.saveDigests,
    },
    {
      action: "verify",
      label: AI_TEXT.verify,
      busyLabel:
        view.settings?.provider === GROK_BOT_PROVIDER ? AI_TEXT.verifyingBot : AI_TEXT.verifying,
      blocked: verifyReason !== null,
      hint: explained ? undefined : (verifyReason ?? undefined),
      reasonId: explained ? saveReasonId : undefined,
      onClick: form.verifyNow,
      tone: "quiet",
    },
  ];

  if (form.fields.provider !== "openrouter" || !view.connect) return buttons;

  return [
    ...buttons,
    {
      action: "connect",
      label: AI_TEXT.connect,
      busyLabel: AI_TEXT.connecting,
      blocked: view.key === "no-sealing-key",
      reasonId: view.key === "no-sealing-key" ? saveReasonId : undefined,
      onClick: form.connect,
      tone: "quiet",
      tip: AI_TEXT.connectHelp,
    },
  ];
}
