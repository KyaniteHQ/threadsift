import { z } from "zod";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import type { AiSettingsView } from "../../../core/contract/ai-settings-contract.ts";
import {
  BindingProviderSchema,
  BotProviderSchema,
  CliChoiceSchema,
  CliPreferenceSchema,
  CliProviderSchema,
  HttpProviderSchema,
} from "../../../core/contract/provider-families.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import type { Sealer } from "../../../core/kernel/sealed-secret.ts";

const BotRowSchema = z
  .object({
    provider: BotProviderSchema,
    model: z.null(),
    baseUrl: z.null(),
    sealedKey: z.null(),
    effort: z.null(),
    cliChoice: z.null(),
  })
  .transform(
    ({ provider, baseUrl, sealedKey }) =>
      ({
        provider,
        baseUrl,
        sealedKey,
        view: (): AiSettingsView["settings"] => ({ family: "bot", provider }),
      }) as const,
  );

const BindingRowSchema = z
  .object({
    provider: BindingProviderSchema,
    model: z.string(),
    baseUrl: z.null(),
    sealedKey: z.null(),
  })
  .transform(
    (row) =>
      ({
        ...row,
        connect: (): Promise<ModelAi> =>
          Promise.resolve({
            readiness: "ready",
            config: { kind: "binding", provider: row.provider, model: row.model },
          }),
        view: (): AiSettingsView["settings"] => ({
          family: "binding",
          provider: row.provider,
          model: row.model,
        }),
      }) as const,
  );

const CliRowSchema = z
  .object({
    provider: CliProviderSchema,
    model: z.string().nullable(),
    baseUrl: z.null(),
    sealedKey: z.null(),
    effort: z.string().nullable(),
    cliChoice: CliChoiceSchema,
  })
  .transform(({ provider, model, baseUrl, sealedKey, effort, cliChoice: choice }) => {
    const preference = CliPreferenceSchema.parse(
      choice === "custom"
        ? { choice, model: model ?? undefined, effort: effort ?? undefined }
        : { choice },
    );

    return {
      provider,
      baseUrl,
      sealedKey,
      preference,
      connect: (): Promise<ModelAi> =>
        Promise.resolve({ readiness: "ready", config: { kind: "cli", provider, ...preference } }),
      view: (): AiSettingsView["settings"] => ({ family: "cli", provider, ...preference }),
    } as const;
  });

const HttpRowSchema = z
  .object({
    provider: HttpProviderSchema,
    model: z.string(),
    baseUrl: z.string(),
    sealedKey: z.string().nullable(),
    effort: z.string().nullable(),
  })
  .transform(
    (row) =>
      ({
        ...row,
        connect: async (sealer: Readonly<Sealer> | null): Promise<ModelAi> => {
          const key =
            row.sealedKey === null
              ? ""
              : ((await sealer?.open(row.sealedKey, SEALED_AS.providerKey, row.baseUrl)) ?? null);

          return key === null
            ? { readiness: "secret-missing" }
            : {
                readiness: "ready",
                config: {
                  kind: "http",
                  provider: row.provider,
                  baseUrl: row.baseUrl,
                  model: row.model,
                  effort: row.effort ?? undefined,
                  key,
                },
              };
        },
        view: (keyReadable: boolean): AiSettingsView["settings"] => ({
          family: "http",
          provider: row.provider,
          baseUrl: row.baseUrl,
          model: row.model,
          effort: row.effort ?? undefined,
          keySet: row.sealedKey !== null,
          keyReadable,
        }),
      }) as const,
  );

export const StoredSettingsSchema = z.union([
  BotRowSchema,
  BindingRowSchema,
  CliRowSchema,
  HttpRowSchema,
]);

export type Stored = z.infer<typeof StoredSettingsSchema>;
