import { z } from "zod";

import { DigestSchema } from "./digest-schema.ts";
import { ErrorResponseSchema } from "./error-wire.ts";
import { HttpUrlSchema } from "./item-wire.ts";
import { SuppliedPageSchema, PAGE_REFUSALS } from "./supplied-page.ts";
import { ThreadAnswersSchema } from "./thread-answers.ts";

export const SaveItemRequestSchema = z.object({
  content: ThreadAnswersSchema.optional(),
  digest: DigestSchema.optional(),
  fill: z.literal(true).optional(),
  page: SuppliedPageSchema.optional(),
  url: z.string().trim().pipe(HttpUrlSchema),
});

export const SAVE_PAGE_REFUSALS = [...PAGE_REFUSALS, "unsupported-link"] as const;

export const SaveRefusalSchema = ErrorResponseSchema.extend({
  code: z.enum([...SAVE_PAGE_REFUSALS, "refused-host"]).optional(),
});

export type SaveItemInput = z.input<typeof SaveItemRequestSchema>;
