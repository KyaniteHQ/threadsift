import { z } from "zod";

import {
  AiRefusalSchema,
  AiRefusedSchema,
  CliRecommendationSchema,
  SETTINGS_CHANGED,
} from "./ai-contract.ts";
import { READABLE_TEXT } from "./digest-text.ts";
import { isReadableText } from "./plain-text.ts";
import {
  AI_MODEL_MAX,
  CLAUDE_CODE_PROVIDER,
  CODEX_PROVIDER,
  CliPreferenceSchema,
  CliProviderSchema,
  GROK_BOT_PROVIDER,
  ProviderSchema,
} from "./provider-families.ts";
import { ReadingLanguageSchema } from "./reading-language.ts";

const [recommended, defaults, custom] = CliPreferenceSchema.options;
const cliField = z.string().refine(isReadableText).optional();
const cliProvider = { provider: CliProviderSchema };

export const AiSettingsInputSchema = z.union([
  z.discriminatedUnion("choice", [
    recommended.safeExtend(cliProvider),
    defaults.safeExtend(cliProvider),
    custom.safeExtend({
      ...cliProvider,
      model: cliField.pipe(custom.shape.model),
      effort: cliField.pipe(custom.shape.effort),
    }),
  ]),
  z.strictObject({ provider: z.literal(GROK_BOT_PROVIDER) }),
]);

export type AiSettingsInput = z.infer<typeof AiSettingsInputSchema>;

const ModelIdSchema = z.string().min(1).max(AI_MODEL_MAX);

const EffortsSchema = z.array(z.string().min(1)).readonly();

const ModelOptionSchema = z
  .object({
    id: ModelIdSchema,
    label: z.string().min(1).optional(),
    runs: ModelIdSchema.optional(),
    efforts: EffortsSchema,
  })
  .readonly();

export type ModelOption = z.infer<typeof ModelOptionSchema>;

const UnsetModelSchema = z
  .object({
    id: ModelIdSchema.optional(),
    efforts: EffortsSchema.optional(),
  })
  .readonly();

export type UnsetModel = z.infer<typeof UnsetModelSchema>;

const ModelListSchema = z
  .object({
    source: z.enum(["cli", "fixed"]),
    models: z.array(ModelOptionSchema).readonly(),
    unset: UnsetModelSchema,
    typedEfforts: EffortsSchema.optional(),
  })
  .readonly();

export type ModelList = z.infer<typeof ModelListSchema>;

const CliSettingsViewSchema = z.discriminatedUnion("choice", [
  recommended.safeExtend(cliProvider),
  defaults.safeExtend(cliProvider),
  custom.safeExtend(cliProvider),
]);

const CliUnavailableSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal(CLAUDE_CODE_PROVIDER),
    reason: z.literal("binary-missing"),
  }),
  z.object({
    provider: z.literal(CODEX_PROVIDER),
    reason: z.enum(["binary-missing", "home-refused", "catalog-refused"]),
  }),
]);

export type CliUnavailable = z.infer<typeof CliUnavailableSchema>;

export const AiSettingsViewSchema = z.object({
  settings: z
    .union([CliSettingsViewSchema, z.object({ provider: z.literal(GROK_BOT_PROVIDER) })])
    .nullable(),
  providers: z.array(ProviderSchema).min(1).readonly(),
  unavailable: z.array(CliUnavailableSchema).readonly(),
  signedIn: z.array(CliProviderSchema).readonly(),
  sealingKey: z
    .boolean()
    .describe(
      "Whether the Instance has a usable sealing key. Without one, Grok Bot can neither be saved as the Provider nor answer.",
    ),
  recommendations: z.partialRecord(CliProviderSchema, CliRecommendationSchema),
  models: z
    .partialRecord(CliProviderSchema, ModelListSchema)
    .describe(
      "The models of each Claude Code or Codex in `providers`. `source` is `cli` when the program named them, or `fixed` for a list kept from a documentation page. A model has `runs` when its `id` is an alias: the model the alias stands for. `unset` is the model that runs when Model is empty.",
    ),
  language: ReadingLanguageSchema.describe(
    "The language in which the AI writes titles, topics, tags, key points, comment lines and the reasons of Related Items.",
  ),
  revision: z.number().int().min(0),
});

export type AiSettingsView = z.infer<typeof AiSettingsViewSchema>;

export const LanguageSettingSchema = z.strictObject({ language: ReadingLanguageSchema });

export const AiSaveResponseSchema = z.union([AiSettingsViewSchema, AiRefusedSchema]);

export const VerifiedDigestSchema = z.object(READABLE_TEXT);

export type VerifiedDigest = z.infer<typeof VerifiedDigestSchema>;

const VerifyRefusedSchema = AiRefusedSchema.extend({
  reason: z.enum([...AiRefusalSchema.options, SETTINGS_CHANGED]),
});

export type VerifyRefused = z.infer<typeof VerifyRefusedSchema>;

export const VerifyResultSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("done"),
    digest: VerifiedDigestSchema,
    answeredBy: z
      .array(z.string())
      .readonly()
      .optional()
      .describe(
        "The models that answered, as Claude Code reported them. Absent for Codex and Grok Bot.",
      ),
  }),
  VerifyRefusedSchema,
]);
