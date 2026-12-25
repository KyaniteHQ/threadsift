import { CreatedTokenResponseSchema } from "../../../src/core/contract/access-wire.ts";
import { BotUpdateViewSchema } from "../../../src/core/contract/bot-install-contract.ts";
import { parsedFrom } from "../base/calls.ts";
import { attemptCreation } from "../base/creation-attempt.ts";
import { savedSetting } from "../data/setting-save.ts";

const ENDPOINT = "/api/settings/bot-update";

export function fetchBotUpdate(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, BotUpdateViewSchema, { signal });
}

export function createBotToken(read: boolean) {
  return attemptCreation("/api/settings/bot-token", { read }, CreatedTokenResponseSchema);
}

export function saveBotUpdate(autoInstall: boolean) {
  return savedSetting(ENDPOINT, BotUpdateViewSchema, { autoInstall });
}
