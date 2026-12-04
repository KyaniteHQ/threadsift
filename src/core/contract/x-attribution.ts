import { z } from "zod";

import { StatusIdSchema, XHandle, X_NAME_MAX } from "./x-wire.ts";

const SavedQuote = z
  .object({
    id: StatusIdSchema,
    line: z.int().positive(),
    postedAt: z.int().nullable(),
  })
  .readonly();
export type SavedXQuote = z.infer<typeof SavedQuote>;
export const XAttributionSchema = z
  .record(
    XHandle,
    z
      .object({
        displayName: z
          .string()
          .refine((value) => Array.from(value).length <= X_NAME_MAX)
          .nullable(),
        picture: z.string().nullable(),
        quotes: z.array(SavedQuote).readonly().optional(),
      })
      .readonly(),
  )
  .readonly();

export type XAttribution = z.infer<typeof XAttributionSchema>;
