import { z } from "zod";

export const XAttributionSchema = z
  .record(
    z.string().regex(/^[A-Za-z0-9_]+$/u),
    z.object({ displayName: z.string().nullable(), picture: z.string().nullable() }).readonly(),
  )
  .readonly();

export type XAttribution = z.infer<typeof XAttributionSchema>;
