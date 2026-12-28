import { z } from "zod";

import { collapsed } from "../src/core/contract/format.ts";

const FIELD_CHARACTERS = 500;

export interface ErrorAnswer {
  readonly status: number;
  readonly text: string;
}

interface StoreErrorField {
  readonly name: string;
  readonly value: string;
}

type Fields = ReadonlyArray<StoreErrorField>;

function fields(name: string, values: ReadonlyArray<string | undefined>): Fields {
  return values.flatMap((value) => (value === undefined || value === "" ? [] : [{ name, value }]));
}

const ViolationSchema = z.object({ description: z.string().optional() });

const GoogleDetailSchema = z
  .object({
    reason: z.string().optional(),
    message: z.string().optional(),
    metadata: z.record(z.string(), z.string()).optional(),
    fieldViolations: z.array(ViolationSchema).optional(),
    violations: z.array(ViolationSchema).optional(),
  })
  .transform((detail): Fields => [
    ...fields("reason", [detail.reason]),
    ...fields("detail", [detail.message]),
    ...Object.entries(detail.metadata ?? {}).flatMap(([key, value]) => fields(key, [value])),
    ...fields(
      "violation",
      (detail.fieldViolations ?? []).map((item) => item.description),
    ),
    ...fields(
      "violation",
      (detail.violations ?? []).map((item) => item.description),
    ),
  ]);

const GoogleErrorSchema = z
  .object({
    error: z.object({
      status: z.string().optional(),
      message: z.string().optional(),
      details: z.array(GoogleDetailSchema).optional(),
    }),
  })
  .transform(({ error }): Fields => [
    ...fields("status", [error.status]),
    ...fields("message", [error.message]),
    ...(error.details ?? []).flat(),
  ]);

const OAuthErrorSchema = z
  .object({ error: z.string(), error_description: z.string().optional() })
  .transform((body): Fields => [
    ...fields("error", [body.error]),
    ...fields("description", [body.error_description]),
  ]);

const AmoErrorSchema = z
  .object({ code: z.string().optional(), detail: z.string().optional() })
  .transform((body): Fields => [
    ...fields("code", [body.code]),
    ...fields("detail", [body.detail]),
  ]);

const StoreErrorSchema = z.union([GoogleErrorSchema, OAuthErrorSchema, AmoErrorSchema]);

function parsedFields(text: string): Fields {
  try {
    const parsed = StoreErrorSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;

    return [];
  }
}

function shown(value: string): string {
  const characters = Array.from(collapsed(value.replaceAll(/[\p{Cc}|`]+/gu, " ")));
  return characters.length > FIELD_CHARACTERS
    ? `${characters.slice(0, FIELD_CHARACTERS).join("")} (cut at ${String(FIELD_CHARACTERS)} characters)`
    : characters.join("");
}

export function storeErrorFields(answer: Readonly<ErrorAnswer>): Fields {
  return parsedFields(answer.text);
}

export function describeAnswer(answer: Readonly<ErrorAnswer>): string {
  const known = storeErrorFields(answer);
  if (known.length > 0) {
    return `status ${String(answer.status)}: ${known.map((field) => `${shown(field.name)} "${shown(field.value)}"`).join(", ")}`;
  }
  return answer.text.trim() === ""
    ? `status ${String(answer.status)} with an empty body`
    : `status ${String(answer.status)} with a body that is not a known store error (${String(answer.text.length)} characters, not shown)`;
}
