import { z } from "zod";

import type { CliChoice, Provider } from "../../../core/contract/provider-families.ts";
import {
  CliChoiceSchema,
  CliPreferenceSchema,
  CliProviderSchema,
  GROK_BOT_PROVIDER,
} from "../../../core/contract/provider-families.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { settings } from "../../../core/schema/schema.ts";

const BotRowSchema = z.object({ provider: z.literal(GROK_BOT_PROVIDER) });

const CliRowSchema = z
  .object({
    provider: CliProviderSchema,
    model: z.string().nullable(),
    effort: z.string().nullable(),
    cliChoice: CliChoiceSchema,
  })
  .transform(({ provider, model, effort, cliChoice: choice }) => ({
    provider,
    ...CliPreferenceSchema.parse(
      choice === "custom"
        ? { choice, model: model ?? undefined, effort: effort ?? undefined }
        : { choice },
    ),
  }));

export const StoredSettingsSchema = z.union([BotRowSchema, CliRowSchema]);

export type Stored = Readonly<z.infer<typeof StoredSettingsSchema>>;

type Chosen = Readonly<{
  provider: Provider;
  choice?: CliChoice;
  model?: string | undefined;
  effort?: string | undefined;
}>;

export function chosenProviderWrite(
  db: Database,
  { provider, choice: cliChoice, model, effort }: Chosen,
) {
  const row = {
    id: 1,
    provider,
    model: model ?? null,
    effort: effort ?? null,
    cliChoice: cliChoice ?? null,
    baseUrl: null,
    sealedKey: null,
  };

  return db.insert(settings).values(row).onConflictDoUpdate({ target: settings.id, set: row });
}
