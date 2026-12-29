import { DailyCopySchema } from "../../../src/core/contract/daily-copy-contract.ts";
import { parsedFrom } from "../base/calls.ts";

export function fetchDailyCopy(signal?: AbortSignal) {
  return parsedFrom("GET", "/api/daily-copy", DailyCopySchema, { signal });
}
