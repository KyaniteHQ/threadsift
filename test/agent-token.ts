import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import type { Instance } from "./instance.ts";

export interface AgentToken {
  readonly id: number;
  readonly value: string;
}

export async function createAgentToken(
  instance: Instance,
  name: string,
  options: { readonly scopes?: ReadonlyArray<string>; readonly dailyBudget?: number | null } = {},
): Promise<AgentToken> {
  const { token, value } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
    name,
    scopes: ["read", "add"],
    ...options,
  });

  return { id: token.id, value };
}
