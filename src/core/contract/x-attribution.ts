import { z } from "zod";

import { XHandle, X_NAME_MAX } from "./x-wire.ts";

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
      })
      .readonly(),
  )
  .readonly();

export type XAttribution = z.infer<typeof XAttributionSchema>;
