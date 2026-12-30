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
});

export const SaveRefusalSchema = ErrorResponseSchema.extend({
  code: z.enum([...PAGE_REFUSALS, "refused-host"]).optional(),
});

export type SaveItemInput = z.input<typeof SaveItemRequestSchema>;
