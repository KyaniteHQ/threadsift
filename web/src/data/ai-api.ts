import type { z } from "zod";

import {
  AiSettingsViewSchema,
  LanguageSettingSchema,
  AiSaveResponseSchema,
  VerifyResultSchema,
} from "../../../src/core/contract/ai-settings-contract.ts";
import type { AiSettingsInput } from "../../../src/core/contract/ai-settings-contract.ts";
import { GrokBotUnreadySchema } from "../../../src/core/contract/grok-bot-contract.ts";
import type { ReadingLanguage } from "../../../src/core/contract/reading-language.ts";
import { parsedBody, parsedFrom, post, put, unexpected } from "../base/calls.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import {
  AI_SAVE_DEADLINE,
  AI_VERIFY_DEADLINE,
  DATABASE_WRITE_DEADLINE,
} from "../base/write-deadlines.ts";

export type AiView = z.infer<typeof AiSettingsViewSchema>;

const AI_SETTINGS_PATH = "/api/settings/ai";

export function fetchAiSettings(signal?: AbortSignal): Promise<AiView> {
  return parsedFrom("GET", AI_SETTINGS_PATH, AiSettingsViewSchema, { signal });
}

type AiSave =
  | z.infer<typeof AiSaveResponseSchema>
  | {
      readonly kind: "grok-bot-unready";
      readonly code: z.infer<typeof GrokBotUnreadySchema>["code"];
    }
  | Restoring;

export async function saveAiSettings(input: Readonly<AiSettingsInput>): Promise<AiSave> {
  const method = put(AI_SAVE_DEADLINE);
  const response = await callUnlessRestoring(method, AI_SETTINGS_PATH, {
    json: input,
    tolerates: [400],
  });

  if (isRestoring(response)) return RESTORING;

  if (response.status !== 400) return parsedBody(response, AiSaveResponseSchema);

  const unready = GrokBotUnreadySchema.safeParse(await response.json());

  if (!unready.success) throw unexpected(method, AI_SETTINGS_PATH, 400);

  return { kind: "grok-bot-unready", code: unready.data.code };
}

export async function saveReadingLanguage(
  language: ReadingLanguage,
): Promise<Pick<AiView, "language"> | Restoring> {
  const response = await callUnlessRestoring(
    put(DATABASE_WRITE_DEADLINE),
    `${AI_SETTINGS_PATH}/language`,
    { json: { language } },
  );

  return isRestoring(response) ? RESTORING : parsedBody(response, LanguageSettingSchema);
}

type Verification = z.infer<typeof VerifyResultSchema> | Restoring;

export async function verifyAi(): Promise<Verification> {
  const response = await callUnlessRestoring(post(AI_VERIFY_DEADLINE), "/api/settings/ai/verify");

  if (isRestoring(response)) return RESTORING;

  return parsedBody(response, VerifyResultSchema);
}
