import { z } from "zod";

import { LIBRARY_CHANGED_CODE, REFUSAL_CODES } from "./access-contract.ts";
import { BUDGET_SPENT } from "./agent-token-contract.ts";
import { RESTORING_CODE } from "./restore-contract.ts";
import { SEARCH_INDEXING_CODE } from "./search-indexing.ts";

export const NOT_FOUND = "Not found";

export const DEMO_REFUSAL = "This Instance is a read-only demo";

export const ErrorResponseSchema = z.object({
  error: z.string(),
  fetch: z.literal("refused").optional(),
  code: z.enum(REFUSAL_CODES).optional(),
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
