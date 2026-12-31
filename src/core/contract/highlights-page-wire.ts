import { z } from "zod";

import { EntrySchema } from "./highlights-page-contract.ts";

export const HighlightsPageResponseSchema = z.object({
  entries: z.array(EntrySchema).readonly(),
  next: z.string().nullable(),
});

export type HighlightsPage = z.infer<typeof HighlightsPageResponseSchema>;
