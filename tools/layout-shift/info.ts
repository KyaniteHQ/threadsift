import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

const BrowserInstanceSchema = z.object({
  base: z.string(),
  database: z.string().min(1),
  cookie: z.object({ name: z.string(), value: z.string() }),
});
export type BrowserInstance = z.infer<typeof BrowserInstanceSchema>;

const InfoSchema = z.union([
  BrowserInstanceSchema.extend({
    ids: z.record(z.string(), z.number()),
    empty: BrowserInstanceSchema.optional(),
  }),
  z.object({ base: z.string(), code: z.string() }),
]);

export type Info = z.infer<typeof InfoSchema>;

export function readInfo(): Info {
  const file = process.env["LAYOUT_SHIFT_INFO"];

  if (file === undefined) throw new Error("LAYOUT_SHIFT_INFO names no info file of serve.ts");

  return InfoSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function sweepOutput(): string {
  return process.env["LAYOUT_SHIFT_OUT"] ?? join(tmpdir(), "threadsift-layout-shift");
}
