import { eq } from "drizzle-orm";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/ai-provider-contract.ts";
import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import type { AiPorts } from "../../../core/kernel/ports.ts";
import { grokBotSettings } from "../../../core/schema/grok-bot-tables.ts";
import { settings } from "../../../core/schema/schema.ts";
import { readRevision, revisionOf } from "./ai-settings-revision.ts";
import { connectionOf, unreadyAsProvider } from "./grok-bot-ready.ts";
import { openedGrokBot } from "./grok-bot-settings.ts";
import { StoredSettingsSchema } from "./provider-row.ts";
import type { Stored } from "./provider-row.ts";

export type LoadedAi = Readonly<{
  revision: number;
  language: ReadingLanguage;
  saved: Stored | null;
}> &
  (ModelAi | { readonly readiness: "bot" });

async function readinessOf(
  { secrets }: Pick<AiPorts, "secrets">,
  saved: Stored | null,
  bot: Readonly<typeof grokBotSettings.$inferSelect> | undefined,
): Promise<ModelAi | { readonly readiness: "bot" }> {
  if (saved === null) return { readiness: "not-configured" };

  if (saved.provider !== GROK_BOT_PROVIDER) return { readiness: "ready", config: saved };

  const connection = connectionOf(secrets, await openedGrokBot(secrets, bot));

  return { readiness: connection.kind === "ready" ? "bot" : unreadyAsProvider(connection.reason) };
}

export async function loadAiConfig(ports: AiPorts): Promise<LoadedAi> {
  const [[row], counter, [bot]] = await ports.db.batch([
    ports.db.select().from(settings).where(eq(settings.id, 1)),
    readRevision(ports.db),
    ports.db.select().from(grokBotSettings).where(eq(grokBotSettings.id, 1)),
  ]);

  const saved = row === undefined ? null : StoredSettingsSchema.parse(row);

  return { ...revisionOf(counter), saved, ...(await readinessOf(ports, saved, bot)) };
}

export function holdsBot(saved: Stored | null): boolean {
  return saved?.provider === GROK_BOT_PROVIDER;
}
