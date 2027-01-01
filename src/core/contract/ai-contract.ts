import { z } from "zod";

import { utf8Length } from "./encoding.ts";
import type { CliPreferenceSchema, CliProvider } from "./provider-families.ts";

export const CliRecommendationSchema = z
  .object({ model: z.string(), effort: z.string() })
  .readonly();

export type CliRecommendation = z.infer<typeof CliRecommendationSchema>;

type ParsedCliPreference = Readonly<z.infer<typeof CliPreferenceSchema>>;
type CustomPreference = Extract<ParsedCliPreference, { choice: "custom" }>;
type CliPreference =
  | CustomPreference
  | (Exclude<ParsedCliPreference, CustomPreference> & Readonly<{ model?: never; effort?: never }>);

const AiExecutionRefusalSchema = z.enum([
  "wrong-key",
  "model-not-found",
  "no-json",
  "declined",
  "unreachable",
  "timeout",
  "provider-busy",
  "signed-out",
  "cli-not-started",
  "provider-unavailable",
]);

export const AiRefusalSchema = z.enum([
  ...AiExecutionRefusalSchema.options,
  "not-configured",
  "invalid-effort",
  "refused",
  "secret-missing",
  "bot-error",
  "bot-busy",
]);

export type AiRefusal = z.infer<typeof AiRefusalSchema>;

export const AiRefusedSchema = z.object({
  kind: z.literal("refused"),
  reason: AiRefusalSchema,
  status: z.number().int().nullable(),
  levels: z.array(z.string()).readonly().optional(),
});

export type AiRefused = z.infer<typeof AiRefusedSchema>;

export function refusedAi<Reason extends AiRefusal>(
  reason: Reason,
  status: number | null = null,
): AiRefused & { readonly reason: Reason } {
  return { kind: "refused", reason, status };
}

export function retriesAi({ reason, status }: Readonly<AiRefused>): boolean {
  switch (reason) {
    case "unreachable":
    case "timeout":
    case "provider-busy":
    case "bot-error":
    case "bot-busy":
      return true;
    case "no-json":
      return status === null;
    case "invalid-effort":
    case "wrong-key":
    case "model-not-found":
    case "declined":
    case "refused":
    case "provider-unavailable":
    case "not-configured":
    case "signed-out":
    case "cli-not-started":
    case "secret-missing":
      return false;
    default:
      return reason satisfies never;
  }
}

export type ModelAi =
  | { readonly readiness: "not-configured" | "secret-missing" }
  | {
      readonly readiness: "ready";
      readonly config: CliAiConnection;
    };

export type CliAiConnection = Readonly<{ provider: CliProvider }> & CliPreference;

export interface ResolvedCliConnection {
  readonly kind: "cli";
  readonly effort: string | undefined;
  readonly model: string | null;
}

export type CliSelection =
  | ResolvedCliConnection
  | (AiRefused & { readonly reason: "invalid-effort" | "model-not-found" });

export type AiExecution<Result> =
  | {
      readonly kind: "done";
      readonly result: Result;
      readonly answeredBy?: ReadonlyArray<string>;
    }
  | (AiRefused & { readonly reason: z.infer<typeof AiExecutionRefusalSchema> });

export interface AiTaskDefinition<Result> {
  readonly kind: string;
  readonly instructions: string;
  readonly schema: z.ZodType<Result>;
}

export interface AiTaskRequest<Result> {
  readonly config: ResolvedCliConnection;
  readonly instructions: string;
  readonly schema: z.ZodType<Result>;
  readonly input: string;
}

export const SETTINGS_CHANGED = "settings-changed";

export const AI_INPUT_BYTES = 300_000;

export function requestBytes({
  instructions,
  schema,
}: Readonly<Pick<AiTaskDefinition<unknown>, "instructions" | "schema">>): number {
  return utf8Length(instructions) + utf8Length(JSON.stringify(z.toJSONSchema(schema)));
}

export function fitsAiInput(text: string): boolean {
  return utf8Length(text) <= AI_INPUT_BYTES;
}

export const AI_REASON_MAX = 160;

export const AI_REASON_RULE = `one short plain sentence of about 110 characters, never more than ${String(AI_REASON_MAX)}, without square brackets, braces or quotation marks`;

export const AI_DEADLINE_MS = 10 * 60 * 1000;

export const VERIFY_INPUT =
  "A post on Notebook Weekly describes how a reading group keeps a shared notebook. Each reader records a useful passage and its source, then compares notes at the next meeting. The group keeps corrections beside the original passages so readers can see what changed.";
