import { z } from "zod";

import { LIBRARY_CHANGED_CODE, REFUSAL_CODES } from "./access-contract.ts";
import { BUDGET_SPENT, SCOPES, UNKNOWN_TOKEN, lacksScope } from "./agent-token-contract.ts";
import type { Scope } from "./agent-token-contract.ts";
import { RESTORING_CODE } from "./restore-contract.ts";
import { SEARCH_INDEXING_CODE } from "./search-indexing.ts";

export const NOT_FOUND = "Not found";

export const DEMO_REFUSAL = "This Instance is a read-only demo";

export const REQUEST_REFUSAL_CODES = [
  "unknown-token",
  "too-large",
  "refused-host",
  "not-waiting",
  "thread-kept",
] as const;

type RequestRefusalCode = (typeof REQUEST_REFUSAL_CODES)[number];

export interface CodedRefusal<Code extends RequestRefusalCode> {
  readonly error: string;
  readonly code: Code;
}

export interface ScopeRefusal {
  readonly error: string;
  readonly scope: Scope;
}

export function codedRefusal<const Code extends RequestRefusalCode>(
  code: Code,
  error: string,
): CodedRefusal<Code> {
  return { error, code };
}

export function scopeRefusal(scope: Scope): ScopeRefusal {
  return { error: lacksScope(scope), scope };
}

export const UNKNOWN_TOKEN_REFUSAL = codedRefusal("unknown-token", UNKNOWN_TOKEN);

export const ErrorResponseSchema = z.object({
  error: z.string(),
  code: z.enum(REFUSAL_CODES).optional(),
});

export const RequestRefusalSchema = z.object({
  error: z.string(),
  code: z.enum(REQUEST_REFUSAL_CODES).optional(),
  scope: z.enum(SCOPES).optional(),
});

export const TooLargeResponseSchema = z.object({
  error: z.string(),
  code: z.literal("too-large"),
});

export const UnavailableResponseSchema = z.object({
  error: z.string(),
  code: z.literal(RESTORING_CODE),
});

export const SearchIndexingResponseSchema = z.object({
  error: z.string(),
  code: z.literal(SEARCH_INDEXING_CODE),
});

export const LibraryChangedSchema = z.object({
  error: z.string(),
  code: z.literal(LIBRARY_CHANGED_CODE),
});

export const BudgetRefusalSchema = z.object({ error: z.string(), code: z.literal(BUDGET_SPENT) });
