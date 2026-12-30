import { z } from "zod";

export const AI_MODEL_MAX = 240;
export const AI_EFFORT_MAX = 32;

function blankAsUnset(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? undefined : value))
    .optional();
}

export const CLI_CHOICES = ["recommended", "cli-defaults", "custom"] as const;
export const CliChoiceSchema = z.enum(CLI_CHOICES);
export type CliChoice = z.infer<typeof CliChoiceSchema>;

export const CliPreferenceSchema = z.discriminatedUnion("choice", [
  z.strictObject({ choice: z.literal("recommended") }),
  z.strictObject({ choice: z.literal("cli-defaults") }),
  z
    .strictObject({
      choice: z.literal("custom"),
      model: blankAsUnset(AI_MODEL_MAX),
      effort: blankAsUnset(AI_EFFORT_MAX),
    })
    .refine(({ model, effort }) => model !== undefined || effort !== undefined, {
      error: "Custom requires a model or effort.",
    }),
]);

export const CLAUDE_CODE_PROVIDER = "claude-code";
export const CODEX_PROVIDER = "codex";
export const GROK_BOT_PROVIDER = "grok-bot";

export const CliProviderSchema = z.enum([CLAUDE_CODE_PROVIDER, CODEX_PROVIDER]);
export const ProviderSchema = z.enum([...CliProviderSchema.options, GROK_BOT_PROVIDER]);

export type CliProvider = z.infer<typeof CliProviderSchema>;
export type Provider = z.infer<typeof ProviderSchema>;
