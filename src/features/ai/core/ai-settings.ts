import type { SQL } from "drizzle-orm";

import { refusedAi } from "../../../core/contract/ai-contract.ts";
import type { AiRefused, CliAiConnection } from "../../../core/contract/ai-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/ai-provider-contract.ts";
import type {
  AiSettingsInput,
  AiSettingsView,
} from "../../../core/contract/ai-settings-contract.ts";
import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { wokenProviderRetries, wokenWaits } from "../../../core/jobs/job-waiting.ts";
import { OWED_DIGEST_TASK, owedReadsDue } from "../../../core/jobs/scheduled-run.ts";
import type { CliRunner } from "../../../core/kernel/ai-runtime.ts";
import type { AiPorts, Ports } from "../../../core/kernel/ports.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { holdsBot, loadAiConfig } from "./ai-load.ts";
import type { LoadedAi } from "./ai-load.ts";
import { modelListsOf, providersOf, recommendationsOf, runnerFor, signedIn } from "./ai-run.ts";
import { languageSet, settingsAsLoaded } from "./ai-settings-revision.ts";
import { leaveGrokBotWrites, preparedBot } from "./bot-provider.ts";
import type { BotFirst, PreparedSave } from "./bot-provider.ts";
import { chosenProviderWrite } from "./provider-row.ts";
import type { Stored } from "./provider-row.ts";

async function aiView(loaded: LoadedAi, ports: AiPorts): Promise<AiSettingsView> {
  return {
    settings: loaded.saved,
    providers: providersOf(ports.ai),
    unavailable: ports.ai.unavailable,
    signedIn: await signedIn(ports.ai),
    sealingKey: ports.secrets !== null,
    recommendations: recommendationsOf(ports.ai),
    models: modelListsOf(ports.ai),
    language: loaded.language,
    revision: loaded.revision,
  };
}

export async function readAiSettings(ports: AiPorts): Promise<AiSettingsView> {
  return aiView(await loadAiConfig(ports), ports);
}

type CliRefusal = AiRefused | { readonly kind: "recommendation-unavailable" };

async function cliRefusal(
  runner: Readonly<CliRunner>,
  saved: Stored | null,
  input: Readonly<CliAiConnection>,
): Promise<CliRefusal | null> {
  if (
    input.choice === "recommended" &&
    runner.recommendation === undefined &&
    !(saved?.provider === input.provider && saved.choice === "recommended")
  ) {
    return { kind: "recommendation-unavailable" };
  }

  const selection = runner.resolve(input);

  if (selection.kind === "refused") return selection;

  return (await runner.signedIn()) ? null : refusedAi("not-configured");
}

async function preparedCli(
  ports: AiPorts,
  input: Readonly<CliAiConnection>,
): Promise<PreparedSave | CliRefusal | { readonly kind: "provider-not-offered" }> {
  const runner = runnerFor(ports.ai, input.provider);

  if (runner === undefined) return { kind: "provider-not-offered" };

  const { db } = ports;
  const loaded = await loadAiConfig(ports);
  const refusal = await cliRefusal(runner, loaded.saved, input);

  if (refusal !== null) return refusal;

  return {
    guard: settingsAsLoaded(loaded.revision),
    writes: [
      chosenProviderWrite(db, input),
      ...(holdsBot(loaded.saved) ? leaveGrokBotWrites(db, Date.now()) : []),
    ],
  };
}

function preparedSave(ports: AiPorts, input: Readonly<AiSettingsInput>) {
  return input.provider === GROK_BOT_PROVIDER ? preparedBot(ports) : preparedCli(ports, input);
}

type SavedAi =
  | { readonly kind: "saved"; readonly view: AiSettingsView }
  | CliRefusal
  | { readonly kind: "changed" }
  | { readonly kind: "provider-not-offered" }
  | Closed
  | BotFirst;

async function saveWithDigests(
  ports: Pick<Ports, "db" | "jobs">,
  guard: SQL,
  writes: JobWrites,
): Promise<boolean | Closed> {
  const saved = await whileOpen(async () => {
    const { db } = ports;
    const reopened = [
      requeuingDigests(db),
      owedReadsDue(db, OWED_DIGEST_TASK),
      wokenProviderRetries(db, Date.now()),
    ];
    const written = await heldBatch(db, [...writes, ...reopened], guard);

    return written !== null;
  });

  if (saved === true) ports.jobs.wake();

  return saved;
}

export async function saveAiSettings(
  ports: AiPorts & Pick<Ports, "jobs">,
  input: Readonly<AiSettingsInput>,
): Promise<SavedAi> {
  const prepared = await preparedSave(ports, input);

  if ("kind" in prepared) return prepared;

  const written = await saveWithDigests(ports, prepared.guard, prepared.writes);

  if (isClosed(written)) return written;

  if (written) return { kind: "saved", view: await readAiSettings(ports) };

  return { kind: "changed" };
}

export async function saveReadingLanguage(
  { db, jobs }: Pick<Ports, "db" | "jobs">,
  language: ReadingLanguage,
): Promise<Pick<AiSettingsView, "language"> | Closed> {
  const saved = await whileOpen(() =>
    heldBatch(db, [
      languageSet(db, language),
      wokenWaits(db, GROK_BOT_WAIT, Date.now(), { except: "fetch" }),
    ]),
  );

  if (isClosed(saved)) return saved;

  jobs.wake();

  return { language };
}
