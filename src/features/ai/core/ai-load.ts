import { eq } from "drizzle-orm";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import { GROK_BOT_PROVIDER, keyApplies } from "../../../core/contract/provider-families.ts";
import type { HttpProvider } from "../../../core/contract/provider-families.ts";
import { readRevision } from "../../../core/kernel/ai-settings-revision.ts";
import { grokBotSettings } from "../../../core/kernel/grok-bot-tables.ts";
import type { AiPorts, SettingsPorts } from "../../../core/kernel/ports.ts";
import { UninitializedDatabase, settings } from "../../../core/kernel/schema.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import { connectionOf, unreadyAsProvider } from "./grok-bot-ready.ts";
import { openedGrokBot } from "./grok-bot-settings.ts";
import { StoredSettingsSchema } from "./provider-row.ts";
import type { Stored } from "./provider-row.ts";

export interface Snapshot {
  readonly sealer: AiPorts["secrets"];
  readonly revision: number;
  readonly saved: Stored | undefined;
  readonly botSelected: boolean;
}

export type LoadedAi =
  | (Snapshot & ModelAi)
  | (Snapshot & { readonly state: typeof GROK_BOT_PROVIDER });

export async function loadAiConfig(ports: AiPorts): Promise<LoadedAi> {
  const [[row], [counter], [bot]] = await ports.db.batch([
    ports.db.select().from(settings).where(eq(settings.id, 1)),
    readRevision(ports.db),
    ports.db.select().from(grokBotSettings).where(eq(grokBotSettings.id, 1)),
  ]);

  if (counter === undefined) throw new UninitializedDatabase("ai_settings_revision");

  const snapshot = {
    sealer: ports.secrets,
    revision: counter.revision,
    saved: row === undefined ? undefined : StoredSettingsSchema.parse(row),
    botSelected: bot?.useAsProvider === true,
  };

  if (snapshot.botSelected) {
    return botLoaded(
      snapshot,
      connectionOf(ports.secrets, await openedGrokBot(ports.secrets, bot)),
    );
  }

  return modelLoaded(snapshot);
}

function botLoaded(
  snapshot: Readonly<Snapshot>,
  connection: ReturnType<typeof connectionOf>,
): LoadedAi {
  if (connection.kind === "ready") {
    return { ...snapshot, state: GROK_BOT_PROVIDER };
  }

  return { ...snapshot, state: unreadyAsProvider(connection.reason) };
}

async function modelLoaded(snapshot: Readonly<Snapshot>): Promise<Snapshot & ModelAi> {
  const { saved, sealer } = snapshot;

  if (saved === undefined) return { ...snapshot, state: "not-configured" };

  return { ...snapshot, ...(await saved.connect(sealer)) };
}

export function sealedKeyFor(
  saved: Readonly<Stored> | undefined,
  scope: Readonly<{ provider: HttpProvider; baseUrl: string }>,
): string | null {
  return saved !== undefined && saved.sealedKey !== null && keyApplies(saved, scope)
    ? saved.sealedKey
    : null;
}

export async function loadSavedKey(
  ports: SettingsPorts,
  scope: Readonly<{ provider: HttpProvider; baseUrl: string }>,
): Promise<string | undefined> {
  const [row] = await ports.db.select().from(settings).where(eq(settings.id, 1));
  const sealed = sealedKeyFor(
    row === undefined ? undefined : StoredSettingsSchema.parse(row),
    scope,
  );
  const sealer = ports.secrets;

  if (sealed === null || sealer === null) return undefined;

  return (await sealer.open(sealed, SEALED_AS.providerKey, scope.baseUrl)) ?? undefined;
}
