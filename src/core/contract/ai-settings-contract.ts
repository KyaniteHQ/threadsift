import { z } from "zod";

import { AiRefusedSchema, CliRecommendationSchema } from "./ai-contract.ts";
import { DigestSchema } from "./digest-schema.ts";
import { isReadableText } from "./plain-text.ts";
import {
  AI_MODEL_MAX,
  BindingProviderSchema,
  BotProviderSchema,
  CliPreferenceSchema,
  CliProviderSchema,
  HttpProviderSchema,
  PROVIDERS,
  ProviderSchema,
  familiesOf,
} from "./provider-families.ts";
import { SealedCredentialStateSchema } from "./sealed-credential.ts";

const [recommended, defaults, custom] = CliPreferenceSchema.options;
const cliField = z.string().refine(isReadableText).optional();
const cliProvider = { provider: CliProviderSchema };

export const AiSettingsInputSchema = z.union([
  ...familiesOf("http").map(({ input }) => input),
  ...familiesOf("binding").map(({ input }) => input),
  z.discriminatedUnion("choice", [
    recommended.safeExtend(cliProvider),
    defaults.safeExtend(cliProvider),
    custom.safeExtend({
      ...cliProvider,
      model: cliField.pipe(custom.shape.model),
      effort: cliField.pipe(custom.shape.effort),
    }),
  ]),
  ...familiesOf("bot").map(({ input }) => input),
]);

export type AiSettingsInput = z.infer<typeof AiSettingsInputSchema>;

const HttpSettingsViewSchema = z.object({
  family: z.literal("http"),
  provider: HttpProviderSchema,
  baseUrl: z.string(),
  model: z.string(),
  effort: z.string().optional(),
});

const BindingSettingsViewSchema = z.object({
  family: z.literal("binding"),
  provider: BindingProviderSchema,
  model: z.string(),
});

const BotSettingsViewSchema = z.object({
  family: z.literal("bot"),
  provider: BotProviderSchema,
});

const cliView = { family: z.literal("cli"), provider: CliProviderSchema };

const CliSettingsViewSchema = z.discriminatedUnion("choice", [
  recommended.safeExtend(cliView),
  defaults.safeExtend(cliView),
  custom.safeExtend(cliView),
]);

const CLI_UNAVAILABLE_REASONS = ["binary-missing", "home-refused", "catalog-refused"] as const;

const CliUnavailableSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal(PROVIDERS["claude-code"].id),
    reason: z.literal("binary-missing"),
  }),
  z.object({
    provider: z.literal(PROVIDERS.codex.id),
    reason: z.enum(CLI_UNAVAILABLE_REASONS),
  }),
]);

export type CliUnavailable = z.infer<typeof CliUnavailableSchema>;

export type CliUnavailableReason = CliUnavailable["reason"];

export const CliUnavailableResponseSchema = z.object({
  error: z.string(),
  code: z.enum(CLI_UNAVAILABLE_REASONS),
});

export const AiSettingsViewSchema = z.object({
  settings: z
    .union([
      HttpSettingsViewSchema,
      BindingSettingsViewSchema,
      CliSettingsViewSchema,
      BotSettingsViewSchema,
    ])
    .nullable(),
  providers: z.array(ProviderSchema).readonly(),
  unavailable: z.array(CliUnavailableSchema).readonly(),
  signedIn: z.array(CliProviderSchema).readonly(),
  recommendations: z.partialRecord(CliProviderSchema, CliRecommendationSchema),
  key: SealedCredentialStateSchema,
  keySaved: z
    .boolean()
    .describe(
      "True when the Instance stores an API key for the saved Provider, whether or not it can open the key. It is true with `key` at `no-sealing-key` when the key was saved before the sealing key went missing.",
    ),
  publicOnly: z.boolean(),
  revision: z.number().int().min(0),
  connect: z.boolean(),
});

export type AiSettingsView = z.infer<typeof AiSettingsViewSchema>;

export const AiSaveResponseSchema = z.union([AiSettingsViewSchema, AiRefusedSchema]);

export const MODEL_LIST_PAGES = 3;

const MODEL_LIST_SOURCES = ["provider", "cli", "fixed"] as const;

const MODEL_UNLISTED_REASONS = [
  "key-needed",
  "wrong-key",
  "unreachable",
  "no-list",
  "empty",
  "refused",
  "redirected",
] as const;

export type ModelUnlistedReason = (typeof MODEL_UNLISTED_REASONS)[number];

const ModelOptionSchema = z
  .object({
    id: z.string().min(1).max(AI_MODEL_MAX),
    label: z.string().min(1).optional(),
    runs: z.string().min(1).max(AI_MODEL_MAX).optional(),
    efforts: z.array(z.string().min(1)).readonly().optional(),
  })
  .readonly();

export type ModelOption = z.infer<typeof ModelOptionSchema>;

const UnsetModelSchema = z
  .object({
    id: z.string().min(1).max(AI_MODEL_MAX).optional(),
    efforts: z.array(z.string().min(1)).readonly().optional(),
  })
  .readonly();

export type UnsetModel = z.infer<typeof UnsetModelSchema>;

export const ModelListSchema = z.union([
  z
    .object({
      kind: z.literal("listed"),
      source: z.enum(MODEL_LIST_SOURCES),
      models: z.array(ModelOptionSchema).readonly(),
      unset: UnsetModelSchema.optional(),
      typedEfforts: z.array(z.string().min(1)).readonly().optional(),
    })
    .readonly(),
  z.object({ kind: z.literal("unlisted"), reason: z.enum(MODEL_UNLISTED_REASONS) }).readonly(),
]);

export type ModelList = z.infer<typeof ModelListSchema>;

export const ModelListRequestSchema = z.union([
  ...familiesOf("http").map(({ lookup }) => lookup),
  z.strictObject({ provider: z.enum(familiesOf("binding", "cli").map(({ id }) => id)) }),
]);

export type ModelListRequest = z.infer<typeof ModelListRequestSchema>;

export const VerifyResultSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("done"),
    taskId: z.number().int(),
    digest: DigestSchema,
    answeredBy: z
      .array(z.string())
      .readonly()
      .optional()
      .describe(
        "The models that answered, as the Provider reported them. An HTTP Provider that reports none has the requested model here. Absent for Codex, Workers AI and Grok Bot.",
      ),
  }),
  AiRefusedSchema,
]);
