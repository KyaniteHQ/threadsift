import { sql } from "drizzle-orm";

import { GROK_BOT_PROVIDER } from "../contract/provider-families.ts";
import { grokBotSettings, settings } from "../schema/schema.ts";
import type { Database } from "./database.ts";

const GROK_BOT_ROW = {
  id: 1,
  provider: GROK_BOT_PROVIDER,
  baseUrl: null,
  model: null,
  sealedKey: null,
  effort: null,
  cliChoice: null,
} as const;

export function grokBotChosen() {
  return sql`exists (select 1 from ${settings} where ${settings.id} = 1 and ${settings.provider} = ${GROK_BOT_PROVIDER})`;
}

export function grokBotSaved() {
  return sql`exists (select 1 from ${grokBotSettings} where ${grokBotSettings.id} = 1)`;
}

export function providerSet() {
  return sql`exists (select 1 from ${settings} where ${settings.id} = 1)`;
}

export function grokBotChosenWrite(db: Database) {
  return db
    .insert(settings)
    .values(GROK_BOT_ROW)
    .onConflictDoUpdate({ target: settings.id, set: GROK_BOT_ROW });
}
