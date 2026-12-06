import {
  type GrokBotInput,
  GrokBotAddressSchema,
  GrokBotInUseSchema,
  GrokBotSaveResponseSchema,
  type GrokBotTaskResult,
  GrokBotTaskTestSchema,
  GrokBotTestSchema,
  GrokBotViewSchema,
} from "../../src/core/contract/grok-bot-contract.ts";
import { callOk, del, parsedBody, parsedFrom, post, resultFrom } from "./calls.ts";
import { savedSetting } from "./setting-save.ts";
import { isRestoring, callUnlessRestoring } from "./unavailable.ts";
import {
  AI_VERIFY_DEADLINE_MS,
  DATABASE_WRITE_DEADLINE_MS,
  HOP_WRITE_DEADLINE_MS,
} from "./write-deadlines.ts";

const ENDPOINT = "/api/settings/grok-bot";

export function fetchGrokBotSettings(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, GrokBotViewSchema, { signal });
}

export async function fetchGrokBotAddress(signal?: AbortSignal) {
  const { publicOrigin } = await parsedFrom("GET", `${ENDPOINT}/address`, GrokBotAddressSchema, {
    signal,
  });

  return publicOrigin;
}

export function saveGrokBot(input: Readonly<GrokBotInput>) {
  return savedSetting(ENDPOINT, GrokBotSaveResponseSchema, input);
}

export async function removeGrokBot() {
  const response = await callOk(del(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, { tolerates: [409] });

  if (response.status === 409) {
    await parsedBody(response, GrokBotInUseSchema);

    return { kind: "in-use" } as const;
  }

  return { kind: "removed", view: await parsedBody(response, GrokBotViewSchema) } as const;
}

export function testGrokBot() {
  return resultFrom(post(HOP_WRITE_DEADLINE_MS), `${ENDPOINT}/test`, GrokBotTestSchema);
}

type TaskTest =
  | { readonly kind: "tested"; readonly result: GrokBotTaskResult }
  | { readonly kind: "restoring" };

export async function testGrokBotTask(): Promise<TaskTest> {
  const response = await callUnlessRestoring(post(AI_VERIFY_DEADLINE_MS), `${ENDPOINT}/task-test`);

  if (isRestoring(response)) return { kind: "restoring" };

  const { result } = await parsedBody(response, GrokBotTaskTestSchema);

  return { kind: "tested", result };
}
