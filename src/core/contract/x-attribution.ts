import { z } from "zod";

import { XHandle, XNameSchema } from "./x-wire.ts";

export const XAttributionSchema = z
  .record(
    XHandle,
    z
      .object({
        displayName: XNameSchema.nullable(),
        picture: z.string().nullable(),
      })
      .readonly(),
  )
  .readonly();

export type XAttribution = z.infer<typeof XAttributionSchema>;
