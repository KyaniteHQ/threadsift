import { z } from "zod";

import { SOURCES } from "./item-contract.ts";

export const RELATED_MAX = 5;

const RelatedEntrySchema = z.object({
  id: z.number().int(),
  title: z.string().nullable(),
  titleLanguage: z.string().nullable(),
  source: z.enum(SOURCES),
  reason: z
    .string()
    .nullable()
    .describe("Why the two Items belong together. Null when one of them got another Digest since."),
});

export const RelatedSchema = z.array(RelatedEntrySchema).max(RELATED_MAX).readonly();

export type Related = z.infer<typeof RelatedSchema>;
