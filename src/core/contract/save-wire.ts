import { z } from "zod";

import { SuppliedDigestSchema } from "./digest-schema.ts";
import { ErrorResponseSchema } from "./error-wire.ts";
import { HttpUrlSchema } from "./item-wire.ts";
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

export type SaveItemInput = z.input<typeof SaveItemRequestSchema>;
