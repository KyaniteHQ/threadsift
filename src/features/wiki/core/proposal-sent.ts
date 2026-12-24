import { z } from "zod";

const SentNameSchema = z.object({ id: z.number().int().positive(), name: z.string() }).readonly();

export const SentNamesSchema = z
  .object({ newestId: z.number().int().positive(), names: z.array(SentNameSchema).readonly() })
  .readonly();

export type SentName = z.infer<typeof SentNameSchema>;

export type Sent = z.infer<typeof SentNamesSchema>;
