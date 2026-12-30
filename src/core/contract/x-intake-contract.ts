import { z } from "zod";

import { SuppliedDigestSchema } from "./digest-schema.ts";
import { ReadingLanguageSchema, languageName } from "./reading-language.ts";
import type { ReadingLanguage } from "./reading-language.ts";
import { fieldNamesOf, issueCodesOf, reasonsOf } from "./zod-reasons.ts";

export const X_INTAKE_TASK = "x_intake";

export function xIntakeInstructions(language: ReadingLanguage): string {
  return `Read the X post at input.url with its replies, and answer with its thread as content, plus a Digest in ${languageName(language)} when you can. Answer unavailable when the post cannot be read at all.`;
}

const IntakeInputSchema = z.strictObject({ url: z.string(), statusId: z.string() });

type IntakeInput = z.output<typeof IntakeInputSchema>;

export const intakeInputText = (input: Readonly<IntakeInput>): string => JSON.stringify(input);

export const IntakeContextSchema = z
  .object({
    itemId: z.number().int().positive(),
    generation: z.number().int().min(0),
    statusId: z.string(),
    url: z.string(),
    language: ReadingLanguageSchema,
  })
  .readonly();

export const IntakeAnswerSchema = z.union([
  z.strictObject({ content: z.string(), digest: SuppliedDigestSchema.optional() }),
  z.strictObject({ unavailable: z.literal(true) }),
]);

export type IntakeAnswer = z.output<typeof IntakeAnswerSchema>;

const INTAKE_FIELDS = new Set(fieldNamesOf(IntakeAnswerSchema));

export function refusedBodyOf(error: z.ZodError) {
  return { error: reasonsOf(error), logged: issueCodesOf(error, INTAKE_FIELDS) };
}

export const UNREADABLE_BODY = "unreadable-body";
