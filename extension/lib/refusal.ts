import { z } from "zod";

import { SCOPES } from "../../src/core/contract/agent-token-contract.ts";
import { REQUEST_REFUSAL_CODES } from "../../src/core/contract/error-wire.ts";
import { SAVE_PAGE_REFUSALS } from "../../src/core/contract/save-wire.ts";

const UNKNOWN_STRING_IS_ABSENT = z.string().transform((): undefined => undefined);

export const RefusalSchema = z.object({
  error: z.string(),
  code: z
    .enum([...SAVE_PAGE_REFUSALS, ...REQUEST_REFUSAL_CODES])
    .or(UNKNOWN_STRING_IS_ABSENT)
    .optional(),
  scope: z.enum(SCOPES).or(UNKNOWN_STRING_IS_ABSENT).optional(),
});

export type Refusal = z.output<typeof RefusalSchema>;

type RefusedSave = {
  readonly kind:
    | "private-link"
    | "unsupported-short"
    | "unsupported-github"
    | "unsupported-x"
    | "unsupported-reddit"
    | "unsupported-link"
    | "token-refused"
    | "delete-refused"
    | "scope-refused"
    | "thread-kept"
    | "too-large"
    | "failed";
};

type RefusedCheck = "token-refused" | "scope-refused" | "not-instance";

function refusedState(code: Refusal["code"]): RefusedSave {
  switch (code) {
    case "refused-host":
      return { kind: "private-link" };
    case "unsupported-short":
    case "unsupported-github":
    case "unsupported-x":
    case "unsupported-reddit":
    case "unsupported-link":
      return { kind: code };
    case undefined:
    case "unknown-token":
    case "too-large":
    case "not-waiting":
    case "thread-kept":
      return { kind: "failed" };
    default:
      return code satisfies never;
  }
}

export function saveStateOfRefusal(status: number, refusal: Readonly<Refusal> | null): RefusedSave {
  switch (status) {
    case 400:
      return refusedState(refusal?.code);
    case 401:
      return { kind: "token-refused" };
    case 403:
      return { kind: refusal?.scope === "delete" ? "delete-refused" : "scope-refused" };
    case 409:
      return { kind: refusal?.code === "thread-kept" ? "thread-kept" : "failed" };
    case 413:
      return { kind: "too-large" };
    default:
      return { kind: "failed" };
  }
}

export function addressCheckOfRefusal(status: number, refusal: Readonly<Refusal>): RefusedCheck {
  switch (status) {
    case 401:
      return refusal.code === "unknown-token" ? "token-refused" : "not-instance";
    case 403:
      return refusal.scope === "read" ? "scope-refused" : "not-instance";
    default:
      return "not-instance";
  }
}
