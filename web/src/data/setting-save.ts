import type { ZodType } from "zod";

import { parsedFrom, put } from "../base/calls.ts";
import type { JsonBody } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

export function savedSetting<Parsed>(
  path: string,
  schema: ZodType<Parsed>,
  json: JsonBody,
): Promise<Parsed> {
  return parsedFrom(put(DATABASE_WRITE_DEADLINE_MS), path, schema, { json });
}
