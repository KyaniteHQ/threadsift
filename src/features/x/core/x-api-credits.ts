import { z } from "zod";

import { MICROS_PER_USD } from "../../../core/contract/x-api-contract.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";

export const CREDITS_PATH = "/2/usage/credits";

const CreditsSchema = z.object({ data: z.object({ total_balance: z.number() }) });

export function balanceOf(text: string) {
  const usd = parsedJson(CreditsSchema, text)?.data.total_balance;

  return usd === undefined ? null : { usd, micros: Math.round(usd * MICROS_PER_USD) };
}
