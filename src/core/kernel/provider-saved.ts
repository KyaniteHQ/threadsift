import { sql } from "drizzle-orm";

import { GROK_BOT_PROVIDER, ProviderSchema } from "../contract/provider-families.ts";
import { listed } from "../schema/schema-checks.ts";
import { grokBotSettings, settings } from "../schema/schema.ts";

export const PROVIDER_CHOSEN = sql`${settings.id} = 1 and ${settings.provider} in (${listed(ProviderSchema.options)})`;

export function grokBotChosen() {
  return sql`exists (select 1 from ${settings} where ${settings.id} = 1 and ${settings.provider} = ${GROK_BOT_PROVIDER})`;
}

export function grokBotSaved() {
  return sql`exists (select 1 from ${grokBotSettings} where ${grokBotSettings.id} = 1)`;
}

export function providerSet() {
  return sql`exists (select 1 from ${settings} where ${PROVIDER_CHOSEN})`;
}
