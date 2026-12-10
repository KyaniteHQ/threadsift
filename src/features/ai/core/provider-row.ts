import { z } from "zod";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import type { AiSettingsView } from "../../../core/contract/ai-settings-contract.ts";
import {
  keyOptional,
  BindingProviderSchema,
  CliChoiceSchema,
  CliPreferenceSchema,
  CliProviderSchema,
  HttpProviderSchema,
} from "../../../core/contract/provider-families.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import type { Sealer } from "../../../core/kernel/sealed-secret.ts";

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
            state: "ready",
            config: { kind: "binding", provider: row.provider, model: row.model },
          }),
        view: (): AiSettingsView["settings"] => ({ provider: row.provider, model: row.model }),
      }) as const,
  );

const CliRowSchema = z
  .object({
    provider: CliProviderSchema,
    model: z.string(),
    baseUrl: z.null(),
    sealedKey: z.null(),
    effort: z.string().nullable(),
    cliChoice: CliChoiceSchema,
  })
  .transform(({ provider, model, baseUrl, sealedKey, effort, cliChoice: choice }) => {
    const preference = CliPreferenceSchema.parse(
      choice === "custom" ? { choice, model, effort: effort ?? undefined } : { choice },
    );

    return {
      provider,
      baseUrl,
      sealedKey,
      preference,
      connect: (): Promise<ModelAi> =>
        Promise.resolve({ state: "ready", config: { kind: "cli", provider, ...preference } }),
      view: (): AiSettingsView["settings"] =>
        preference.choice === "custom"
          ? { provider, ...preference, effort: preference.effort ?? "" }
          : { provider, ...preference, model: "", effort: "" },
    } as const;
  });

const HttpRowSchema = z
  .object({
    provider: HttpProviderSchema,
    model: z.string(),
    baseUrl: z.string(),
    sealedKey: z.string(),
    effort: z.string().nullable(),
  })
  .transform((row) => {
    const sealedKey = keyOptional(row.provider) && row.sealedKey === "" ? null : row.sealedKey;
    return {
      ...row,
      sealedKey,
      connect: async (sealer: Readonly<Sealer> | null): Promise<ModelAi> => {
        const key =
          sealedKey === null
            ? ""
            : ((await sealer?.open(sealedKey, SEALED_AS.providerKey, row.baseUrl)) ?? null);

        return key === null
          ? { state: "secret-missing" }
          : {
              state: "ready",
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
        provider: row.provider,
        baseUrl: row.baseUrl,
        model: row.model,
        effort: row.effort ?? "",
        keySet: sealedKey !== null,
        keyReadable,
      }),
    } as const;
  });

export const StoredSettingsSchema = z.union([BindingRowSchema, CliRowSchema, HttpRowSchema]);

export type Stored = z.infer<typeof StoredSettingsSchema>;
