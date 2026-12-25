import { ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { abandonedBotTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/provider-families.ts";
import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { waitingFor, wokenJobs } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { SettingsPorts } from "../../../core/kernel/ports.ts";
import { grokBotSaved } from "../../../core/kernel/provider-saved.ts";
import { jobs, settings } from "../../../core/schema/schema.ts";
import { holdsBot, loadAiConfig } from "./ai-load.ts";
import { CURRENT_REVISION } from "./ai-settings-revision.ts";
import { grokBotConnection, unreadyAsSave } from "./grok-bot-ready.ts";

export interface BotFirst {
  readonly kind: "bot-first";
  readonly code: ReturnType<typeof unreadyAsSave>;
}

export function leaveGrokBotWrites(db: Database, now: number): JobWrites {
  return [
    abandonedBotTasks(db, X_INTAKE_TASK),
    wokenJobs(db, now, waitingFor(GROK_BOT_WAIT), ne(jobs.kind, "fetch")),
  ];
}

const GROK_BOT_ROW = {
  id: 1,
  provider: GROK_BOT_PROVIDER,
  baseUrl: null,
  model: null,
  sealedKey: null,
  effort: null,
  cliChoice: null,
} as const;

function grokBotChosenWrite(db: Database) {
  return db
    .insert(settings)
    .values(GROK_BOT_ROW)
    .onConflictDoUpdate({ target: settings.id, set: GROK_BOT_ROW });
}

type PreparedBot = BotFirst | { readonly guard: SQL; readonly writes: JobWrites };

export async function preparedBot(ports: SettingsPorts): Promise<PreparedBot> {
  const connection = await grokBotConnection(ports);

  if (connection.kind === "unready") {
    return { kind: "bot-first", code: unreadyAsSave(connection.reason) };
  }

  const loaded = await loadAiConfig(ports);

  return {
    guard: sql`${CURRENT_REVISION} = ${loaded.revision} and ${grokBotSaved()}`,
    writes: holdsBot(loaded.saved) ? [] : [grokBotChosenWrite(ports.db)],
  };
}
