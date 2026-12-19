import type { z } from "zod";

import { parseJsonText } from "../contract/json-text.ts";

export function parsedJson<Schema extends z.ZodType>(
  schema: Schema,
  text: string,
): z.output<Schema> | null {
  const result = parseJsonText(schema, text);

  return result?.success === true ? (result.data ?? null) : null;
}
