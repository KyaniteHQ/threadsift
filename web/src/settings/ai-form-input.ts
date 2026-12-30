import type { AiSettingsInput } from "../../../src/core/contract/ai-settings-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { useAiFields } from "./use-ai-fields.ts";

type Fields = Readonly<ReturnType<typeof useAiFields>>;

export function settingsInput({ provider, preference, model, effort }: Fields): AiSettingsInput {
  if (provider === GROK_BOT_PROVIDER) return { provider };

  return preference === "custom"
    ? { provider, choice: preference, model: model.value, effort: effort.value }
    : { provider, choice: preference };
}

export function lacksCustomChoice({ provider, preference, model, effort }: Fields): boolean {
  return (
    provider !== GROK_BOT_PROVIDER &&
    preference === "custom" &&
    model.value.trim() === "" &&
    effort.value.trim() === ""
  );
}
