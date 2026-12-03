import { readFileSync } from "node:fs";

import { z } from "zod";

const InfoSchema = z.union([
  z.object({
    base: z.string(),
    ids: z.record(z.string(), z.number()),
    cookie: z.object({ name: z.string(), value: z.string() }),
  }),
  z.object({ base: z.string(), code: z.string() }),
]);

export type Info = z.infer<typeof InfoSchema>;

export function readInfo(): Info {
  const file = process.env["LAYOUT_SHIFT_INFO"];

  if (file === undefined) throw new Error("LAYOUT_SHIFT_INFO names no info file of serve.ts");

  return InfoSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}
