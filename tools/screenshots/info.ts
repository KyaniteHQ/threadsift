import { readFileSync } from "node:fs";

import { z } from "zod";

const BrowserInstanceSchema = z.object({
  base: z.string(),
  cookie: z.object({ name: z.string(), value: z.string() }),
});

const InfoSchema = BrowserInstanceSchema.extend({
  ownerKey: z.string(),
  ids: z.record(z.string(), z.number()),
  empty: BrowserInstanceSchema,
});

export type BrowserInstance = z.infer<typeof BrowserInstanceSchema>;
export type Info = z.infer<typeof InfoSchema>;

export const readInfo = (file: string): Info =>
  InfoSchema.parse(JSON.parse(readFileSync(file, "utf8")));
