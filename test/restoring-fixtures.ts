import { UnavailableResponseSchema } from "../src/core/contract/error-wire.ts";
import { PASTE_RESTORING_REFUSAL } from "../src/core/contract/restore-contract.ts";
import type { Answer } from "./instance.ts";

export const PASTE_HELD = { status: 503, body: PASTE_RESTORING_REFUSAL };

export function refusal(answer: Answer) {
  return { status: answer.status, body: UnavailableResponseSchema.parse(JSON.parse(answer.body)) };
}
