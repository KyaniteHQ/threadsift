import { AiSettingsInputSchema } from "../../../src/core/contract/ai-settings-contract.ts";
import { PROVIDERS, isCliProvider } from "../../../src/core/contract/provider-families.ts";
import { FIELD_TEXT } from "../base/text.ts";
import { AI_TEXT } from "../data/ai-text.ts";
import { effortToSend } from "./model-levels.ts";
import type { useAiFields } from "./use-ai-fields.ts";

function fieldValue(
  fields: ReturnType<typeof useAiFields>,
  name: "baseUrl" | "key" | "model" | "effort",
): string {
  if (name === "key") return fields.sendable;

  return name === "effort" ? effortToSend(fields) : fields[name].value;
}

export function settingsInput(fields: ReturnType<typeof useAiFields>) {
  const { provider, preference: choice } = fields;
  if (isCliProvider(provider)) {
    const values =
      choice === "custom" ? { model: fields.model.value, effort: fields.effort.value } : {};
    return AiSettingsInputSchema.parse({ provider, choice, ...values });
  }

  const entries = PROVIDERS[provider].names.map((name) => {
    const value = fieldValue(fields, name);
    return [name, name === "key" && value === "" ? undefined : value];
  });
  return AiSettingsInputSchema.parse({ provider, ...Object.fromEntries(entries) });
}

function missingCustomOverrides(fields: Readonly<ReturnType<typeof useAiFields>>): boolean {
  return (
    isCliProvider(fields.provider) &&
    fields.preference === "custom" &&
    fields.model.value.trim() === "" &&
    fields.effort.value.trim() === ""
  );
}

function blankModel(fields: Readonly<ReturnType<typeof useAiFields>>): boolean {
  return (
    !isCliProvider(fields.provider) &&
    "model" in PROVIDERS[fields.provider].fields &&
    fields.model.value.trim() === ""
  );
}

export function modelRefusal(fields: Readonly<ReturnType<typeof useAiFields>>): string | null {
  if (missingCustomOverrides(fields)) return AI_TEXT.customMissing;

  return blankModel(fields) ? FIELD_TEXT.required : null;
}
