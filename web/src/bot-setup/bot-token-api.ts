import { CreatedTokenResponseSchema } from "../../../src/core/contract/access-wire.ts";
import { attemptCreation } from "../base/creation-attempt.ts";

export function createBotToken(read: boolean) {
  return attemptCreation("/api/settings/bot-token", { read }, CreatedTokenResponseSchema);
}
