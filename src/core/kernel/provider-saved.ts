import { sql } from "drizzle-orm";

import { GROK_BOT_PROVIDER } from "../contract/provider-families.ts";
import type { Provider } from "../contract/provider-families.ts";
import { grokBotSettings, settings } from "../schema/schema.ts";
import { selectById } from "./database.ts";
import type { Database } from "./database.ts";

export async function savedProvider(db: Database): Promise<Provider | null> {
  const [row] = await selectById(db.select({ provider: settings.provider }), settings, 1);

  return row?.provider ?? null;
}

export function grokBotChosen() {
  return sql`exists (select 1 from ${settings} where ${settings.id} = 1 and ${settings.provider} = ${GROK_BOT_PROVIDER})`;
}

export function grokBotSaved() {
  return sql`exists (select 1 from ${grokBotSettings} where ${grokBotSettings.id} = 1)`;
}

export function providerSet() {
  return sql`exists (select 1 from ${settings} where ${settings.id} = 1)`;
}
