import { CallerScopesResponseSchema } from "../../src/core/contract/access-wire.ts";
import { missingScope } from "../../src/core/contract/agent-token-contract.ts";
import type { NeededScopes } from "../../src/core/contract/agent-token-contract.ts";
import { isTimeout } from "../../src/core/contract/deadline.ts";
import { NotSavedSchema } from "../../src/core/contract/save-wire.ts";
import type { NotSaved } from "../../src/core/contract/save-wire.ts";
import { instanceRequest, isSendableToken } from "./config.ts";
import type { Config } from "./config.ts";
import { addressCheckOfRefusal } from "./refusal.ts";
import type { AddressCheck } from "./state.ts";

const HeldScopesSchema = CallerScopesResponseSchema.pick({ scopes: true });

const EXTENSION_SCOPES = ["read", "add"] as const satisfies NeededScopes;

type Reply =
  | { readonly kind: "scopes"; readonly scopes: ReadonlyArray<string> }
  | { readonly kind: "refusal"; readonly refusal: NotSaved }
  | { readonly kind: "other" }
  | { readonly kind: "unread"; readonly check: AddressCheck };

function replyOf(text: string): Reply {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "other" };
  }

  const held = HeldScopesSchema.safeParse(json);

  if (held.success) return { kind: "scopes", scopes: held.data.scopes };

  const refusal = NotSavedSchema.safeParse(json);

  return refusal.success ? { kind: "refusal", refusal: refusal.data } : { kind: "other" };
}

async function replyFrom(response: Response): Promise<Reply> {
  try {
    return replyOf(await response.text());
  } catch (error) {
    const timedOut = isTimeout(error);

    return { kind: "unread", check: timedOut ? "timed-out" : "check-failed" };
  }
}

function checkOfReply(status: number, reply: Readonly<Reply>): AddressCheck {
  if (reply.kind === "unread") return reply.check;

  if (status === 200 && reply.kind === "scopes") {
    return missingScope(reply.scopes, EXTENSION_SCOPES) === undefined ? "works" : "scope-refused";
  }

  return reply.kind === "refusal" ? addressCheckOfRefusal(status, reply.refusal) : "not-instance";
}

async function checkOf(response: Response): Promise<AddressCheck> {
  if (response.type === "opaqueredirect") return "not-instance";

  if (response.status >= 500) return "check-failed";

  return checkOfReply(response.status, await replyFrom(response));
}

export async function checkAddress(config: Readonly<Config>): Promise<AddressCheck> {
  if (!isSendableToken(config.token)) return "token-refused";

  const outcome = await instanceRequest(config, "/api/scopes", {
    method: "GET",
    event: "address-check-failed",
    redirect: "manual",
  });

  if (outcome.kind === "answered") return checkOf(outcome.response);

  return outcome.failure === "unknown" ? "unreachable" : outcome.failure;
}
