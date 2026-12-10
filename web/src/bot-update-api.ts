import { CreatedTokenResponseSchema } from "../../src/core/contract/access-wire.ts";
import { BotUpdateViewSchema } from "../../src/core/contract/bot-install-contract.ts";
import { parsedFrom, post } from "./calls.ts";
import { savedSetting } from "./setting-save.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

const ENDPOINT = "/api/settings/bot-update";

export function fetchBotUpdate(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, BotUpdateViewSchema, { signal });
}

export function createBotToken(read: boolean) {
  return parsedFrom(
    post(DATABASE_WRITE_DEADLINE_MS),
    "/api/settings/bot-token",
    CreatedTokenResponseSchema,
    { json: { read } },
  );
}

export function saveBotUpdate(autoInstall: boolean) {
  return savedSetting(ENDPOINT, BotUpdateViewSchema, { autoInstall });
}
