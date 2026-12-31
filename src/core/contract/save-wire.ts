import { z } from "zod";

import { BUDGET_SPENT, SCOPES } from "./agent-token-contract.ts";
import { SuppliedDigestSchema } from "./digest-schema.ts";
import { ErrorResponseSchema, REQUEST_REFUSAL_CODES } from "./error-wire.ts";
import { HttpUrlSchema } from "./item-wire.ts";
import { RESTORING_CODE } from "./restore-contract.ts";
import { SuppliedPageSchema, PAGE_REFUSALS } from "./supplied-page.ts";

export const SaveItemRequestSchema = z.object({
  content: z.string().optional(),
  digest: SuppliedDigestSchema.optional(),
  page: SuppliedPageSchema.optional(),
  url: z.string().trim().pipe(HttpUrlSchema),
  replaces: HttpUrlSchema.optional(),
});

export const SaveRefusalSchema = ErrorResponseSchema.extend({
  code: z.enum([...PAGE_REFUSALS, "refused-host", "gone"]).optional(),
});

export const SaveWaitingSchema = z.object({
  error: z.string(),
  code: z.literal("waiting"),
});

export const SaveOvertakenSchema = z.object({
  error: z.string(),
  code: z.literal("overtaken"),
});

export const NotSavedSchema = z.object({
  error: z.string(),
  code: z
    .enum([
      ...PAGE_REFUSALS,
      ...REQUEST_REFUSAL_CODES,
      "gone",
      "waiting",
      "overtaken",
      BUDGET_SPENT,
      RESTORING_CODE,
    ])
    .optional(),
  scope: z.enum(SCOPES).optional(),
});

export type NotSaved = Readonly<z.infer<typeof NotSavedSchema>>;

export type SaveItemInput = z.input<typeof SaveItemRequestSchema>;
