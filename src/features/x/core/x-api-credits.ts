import { z } from "zod";

import { MICROS_PER_USD } from "../../../core/contract/x-api-contract.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";

const CreditsSchema = z.object({ data: z.object({ total_balance: z.number() }) });

export function balanceUsdOf(text: string): number | null {
  return parsedJson(CreditsSchema, text)?.data.total_balance ?? null;
}

export function balanceMicrosOf(text: string): number | null {
  const usd = balanceUsdOf(text);

  return usd === null ? null : Math.round(usd * MICROS_PER_USD);
}
