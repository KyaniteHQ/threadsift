import { z } from "zod";

import type { StoreAnswer } from "./extension-store-access.ts";

const FIELD_CHARACTERS = 500;

export interface StoreErrorField {
  readonly name: string;
  readonly value: string;
}

type Fields = readonly StoreErrorField[];

function fields(name: string, values: readonly (string | undefined)[]): Fields {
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
  } catch {
    return [];
  }
}

function cleaned(value: string): string {
  const characters = Array.from(
    value
      .replaceAll(/[\p{Cc}|`]+/gu, " ")
      .replaceAll(/\s+/gu, " ")
      .trim(),
  );
  return characters.length > FIELD_CHARACTERS
    ? `${characters.slice(0, FIELD_CHARACTERS).join("")} (cut at ${String(FIELD_CHARACTERS)} characters)`
    : characters.join("");
}

export function storeErrorFields(answer: Readonly<StoreAnswer>): Fields {
  return parsedFields(answer.text).map((field) => ({
    name: cleaned(field.name),
    value: cleaned(field.value),
  }));
}

export function describeAnswer(answer: Readonly<StoreAnswer>): string {
  const known = storeErrorFields(answer);
  if (known.length > 0) {
    return `status ${String(answer.status)}: ${known.map((field) => `${field.name} "${field.value}"`).join(", ")}`;
  }
  return answer.text.trim() === ""
    ? `status ${String(answer.status)} with an empty body`
    : `status ${String(answer.status)} with a body that is not a known store error (${String(answer.text.length)} characters, not shown)`;
}
