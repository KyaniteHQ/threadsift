import { z } from "zod";

import type { CliAiConnection } from "../../../core/contract/ai-contract.ts";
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

export function chosenProviderWrite(
  db: Database,
  chosen: Readonly<CliAiConnection | { provider: typeof GROK_BOT_PROVIDER }>,
) {
  const cli = chosen.provider === GROK_BOT_PROVIDER ? null : chosen;
  const custom = cli?.choice === "custom" ? cli : null;
  const row = {
    id: 1,
    provider: chosen.provider,
    model: custom?.model ?? null,
    effort: custom?.effort ?? null,
    cliChoice: cli?.choice ?? null,
    baseUrl: null,
    sealedKey: null,
  };

  return db.insert(settings).values(row).onConflictDoUpdate({ target: settings.id, set: row });
}
