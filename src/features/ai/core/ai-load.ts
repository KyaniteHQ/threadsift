import { eq } from "drizzle-orm";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import { hasKind, keyApplies } from "../../../core/contract/provider-families.ts";
import type {
  BindingProvider,
  CliProvider,
  HttpProvider,
  Provider,
  ProviderOf,
} from "../../../core/contract/provider-families.ts";
import type { SealedCredentialState } from "../../../core/contract/sealed-credential.ts";
import type { AiPorts, SettingsPorts } from "../../../core/kernel/ports.ts";
import { SEALED_AS, sealedCredentialState } from "../../../core/kernel/sealed-secret.ts";
import { grokBotSettings } from "../../../core/schema/grok-bot-tables.ts";
import { UninitializedDatabase, settings } from "../../../core/schema/schema.ts";
import { readRevision } from "./ai-settings-revision.ts";
import { connectionOf, unreadyAsProvider } from "./grok-bot-ready.ts";
import { openedGrokBot } from "./grok-bot-settings.ts";
import { StoredSettingsSchema } from "./provider-row.ts";
import type { Stored } from "./provider-row.ts";

interface Snapshot {
  readonly sealer: AiPorts["secrets"];
  readonly revision: number;
  readonly saved: Stored | undefined;
}

export type LoadedAi = Snapshot &
  (
    | (Extract<ModelAi, { readiness: "not-configured" | "secret-missing" }> & {
        readonly provider: Provider | null;
      })
    | { readonly readiness: "ready"; readonly provider: ProviderOf<"bot"> }
    | (Extract<ModelAi, { readiness: "ready" }> & {
        readonly provider: HttpProvider | BindingProvider | CliProvider;
      })
  );

function storedIn(row: Readonly<typeof settings.$inferSelect> | undefined): Stored | undefined {
  return row === undefined ? undefined : StoredSettingsSchema.parse(row);
}

export async function loadAiConfig(ports: AiPorts): Promise<LoadedAi> {
  const [[row], [counter], [bot]] = await ports.db.batch([
    ports.db.select().from(settings).where(eq(settings.id, 1)),
    readRevision(ports.db),
    ports.db.select().from(grokBotSettings).where(eq(grokBotSettings.id, 1)),
  ]);

  if (counter === undefined) throw new UninitializedDatabase("ai_settings_revision");

  const saved = storedIn(row);
  const snapshot = { sealer: ports.secrets, revision: counter.revision, saved };

  if (saved === undefined) return { ...snapshot, provider: null, readiness: "not-configured" };

  if (hasKind("bot", saved)) {
    const connection = connectionOf(ports.secrets, await openedGrokBot(ports.secrets, bot));

    return connection.kind === "ready"
      ? { ...snapshot, readiness: "ready", provider: saved.provider }
      : { ...snapshot, provider: saved.provider, readiness: unreadyAsProvider(connection.reason) };
  }

  return { ...snapshot, provider: saved.provider, ...(await saved.connect(ports.secrets)) };
}

export function keySavedIn({ saved }: Readonly<Pick<LoadedAi, "saved">>): boolean {
  return saved !== undefined && saved.sealedKey !== null;
}

export function keyStateOf(
  loaded: Readonly<Pick<LoadedAi, "sealer" | "saved" | "readiness">>,
): SealedCredentialState {
  return sealedCredentialState(
    loaded.sealer,
    keySavedIn(loaded) ? { opened: loaded.readiness !== "secret-missing" } : null,
  );
}

export function holdsBot(saved: Readonly<Stored> | undefined): boolean {
  return saved !== undefined && hasKind("bot", saved);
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
  const sealed = sealedKeyFor(storedIn(row), scope);
  const sealer = ports.secrets;

  if (sealed === null || sealer === null) return undefined;

  return (await sealer.open(sealed, SEALED_AS.providerKey, scope.baseUrl)) ?? undefined;
}
