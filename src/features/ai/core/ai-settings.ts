import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { AiRefused } from "../../../core/contract/ai-contract.ts";
import type {
  AiSettingsInput,
  AiSettingsView,
} from "../../../core/contract/ai-settings-contract.ts";
import { hasKind } from "../../../core/contract/provider-families.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { wokenProviderRetries } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports, SettingsPorts } from "../../../core/kernel/ports.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { settings } from "../../../core/schema/schema.ts";
import { holdsBot, keySavedIn, keyStateOf, loadAiConfig } from "./ai-load.ts";
import type { LoadedAi } from "./ai-load.ts";
import { nextSettings } from "./ai-next-settings.ts";
import type { ModelSettingsInput } from "./ai-next-settings.ts";
import { providersOf, recommendationsOf, signedIn } from "./ai-run.ts";
import { CURRENT_REVISION } from "./ai-settings-revision.ts";
import { leaveGrokBotWrites, preparedBot } from "./bot-provider.ts";
import type { BotFirst } from "./bot-provider.ts";

async function aiView(loaded: LoadedAi, ports: SettingsPorts): Promise<AiSettingsView> {
  return {
    settings: loaded.saved?.view() ?? null,
    providers: providersOf(ports.ai),
    unavailable: ports.ai.unavailable,
    signedIn: await signedIn(ports.ai),
    recommendations: recommendationsOf(ports.ai),
    key: keyStateOf(loaded),
    keySaved: keySavedIn(loaded),
    publicOnly: ports.ai.publicOnly,
    revision: loaded.revision,
    connect: ports.config.publicOrigin !== null,
  };
}

export async function readAiSettings(ports: SettingsPorts): Promise<AiSettingsView> {
  return aiView(await loadAiConfig(ports), ports);
}

export async function prepareAiSettings(ports: SettingsPorts, input: Readonly<ModelSettingsInput>) {
  const loaded = await loadAiConfig(ports);
  const next = await nextSettings(ports, loaded, input);

  return "kind" in next
    ? next
    : ({
        row: { id: 1, ...next },
        revision: loaded.revision,
        replacesBot: holdsBot(loaded.saved),
      } as const);
}

type Prepared = Exclude<
  Awaited<ReturnType<typeof prepareAiSettings>>,
  { readonly kind: "refused" | "recommendation-unavailable" }
>;

export type PreparedSave = Prepared;

export function providerWrites(db: Database, { row, replacesBot }: Readonly<Prepared>): JobWrites {
  return [
    db.insert(settings).values(row).onConflictDoUpdate({ target: settings.id, set: row }),
    ...(replacesBot ? leaveGrokBotWrites(db, Date.now()) : []),
  ];
}

async function preparedSave(ports: SettingsPorts, input: Readonly<AiSettingsInput>) {
  if (hasKind("bot", input)) return preparedBot(ports);

  const prepared = await prepareAiSettings(ports, input);

  if ("kind" in prepared) return prepared;

  return {
    guard: sql`${CURRENT_REVISION} = ${prepared.revision}`,
    writes: providerWrites(ports.db, prepared),
  };
}

type SavedAi =
  | { readonly kind: "saved"; readonly view: AiSettingsView }
  | AiRefused
  | { readonly kind: "changed" }
  | { readonly kind: "recommendation-unavailable" }
  | { readonly kind: "provider-not-offered" }
  | Closed
  | BotFirst;

export async function saveWithDigests(
  ports: Pick<Ports, "db" | "jobs">,
  guard: SQL,
  writes: JobWrites,
): Promise<boolean | Closed> {
  const saved = await whileOpen(async () => {
    const { db } = ports;
    const reopened = [requeuingDigests(db), wokenProviderRetries(db, Date.now())];
    const written = await heldBatch(db, [...writes, ...reopened], guard);

    return written !== null;
  });

  if (saved === true) ports.jobs.wake();

  return saved;
}

export async function saveAiSettings(
  ports: SettingsPorts & Pick<Ports, "jobs">,
  input: Readonly<AiSettingsInput>,
): Promise<SavedAi> {
  if (!providersOf(ports.ai).includes(input.provider)) return { kind: "provider-not-offered" };

  const prepared = await preparedSave(ports, input);

  if ("kind" in prepared) return prepared;

  const written = await saveWithDigests(ports, prepared.guard, prepared.writes);

  if (isClosed(written)) return written;

  if (written) return { kind: "saved", view: await readAiSettings(ports) };

  return { kind: "changed" };
}
