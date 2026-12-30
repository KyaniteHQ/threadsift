import { z } from "zod";

import { isLongerThan } from "./encoding.ts";
import type { Source } from "./item-contract.ts";
import { WholeCount } from "./whole-count.ts";

export const PASTED_TEXT_BYTES = 250_000;

export function exceedsPastedText(text: string): boolean {
  return isLongerThan(text, PASTED_TEXT_BYTES);
}

export function postMarkdown(source: Source | undefined, text: string): string {
  if (source !== "reddit") return text;

  const ticks = text.split(/[^`]+/u).reduce((most, run) => (run.length > most.length ? run : most));
  const fence = `\`\`\`${ticks}`;

  return `${fence}\n${text}\n${fence}`;
}

export const PastedTextSchema = z.object({
  text: z
    .string()
    .refine((text) => text.isWellFormed(), "a pasted text is well-formed Unicode")
    .refine((text) => text.trim() !== "", "a pasted text holds more than whitespace")
    .refine(
      (text) => !exceedsPastedText(text),
      `a pasted text holds at most ${String(PASTED_TEXT_BYTES)} bytes of UTF-8`,
    )
    .nullable(),
  revision: WholeCount,
});

export type TextChange = Readonly<z.infer<typeof PastedTextSchema>>;
