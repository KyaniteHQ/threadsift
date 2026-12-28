import type { z } from "zod";

export function parsedJson<Answer>(
  source: string,
  text: string,
  schema: z.ZodType<Answer>,
): Answer {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${source} answered ${String(text.length)} characters that are not JSON`);
  }

  return schema.parse(value);
}

export async function answerJson<Answer>(
  source: string,
  answer: { readonly text: () => Promise<string> },
  schema: z.ZodType<Answer>,
): Promise<Answer> {
  return parsedJson(source, await answer.text(), schema);
}
