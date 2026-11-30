import type { z } from "zod";

export function parseJsonText<Schema extends z.ZodType>(schema: Schema, text: string) {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return null;

    throw error;
  }

  return schema.safeParse(value);
}
