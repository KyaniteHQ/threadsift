import {
  CreatedTokenResponseSchema,
  TokenListResponseSchema,
} from "../src/core/contract/access-wire.ts";
import type { Instance, Json } from "./instance.ts";

const FIRST_STATUS = 5_000_000_000;

export const xLink = (number: number): string =>
  `https://x.com/someone/status/${String(FIRST_STATUS + number)}`;

interface BudgetToken {
  readonly id: number;
  readonly value: string;
}

export async function makeToken(
  instance: Instance,
  dailyBudget: number | null,
  name = "budget agent",
  scopes: ReadonlyArray<string> = ["read", "add"],
): Promise<BudgetToken> {
  const { token, value } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
    name,
    scopes: [...scopes],
    dailyBudget,
  });

  return { id: token.id, value };
}

export async function budgetOf(instance: Instance, id: number) {
  const { tokens } = await instance.read("GET", "/api/tokens", TokenListResponseSchema);
  const found = tokens.find((token) => token.id === id);

  if (found === undefined) throw new Error(`token ${String(id)} is not listed`);

  return found.budget;
}

export const addLink = (
  instance: Instance,
  token: BudgetToken,
  number: number,
  extra: Readonly<Record<string, Json>> = {},
) => instance.sendWithToken(token.value, "POST", "/api/items", { url: xLink(number), ...extra });

export const addBatch = (instance: Instance, token: BudgetToken, numbers: ReadonlyArray<number>) =>
  instance.sendWithToken(token.value, "POST", "/api/items/batch", {
    links: numbers.map((number) => ({ url: xLink(number) })),
  });

export function nextMidnight(now: number): number {
  const day = new Date(now);

  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1);
}
