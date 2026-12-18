import { ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import { CURRENT_REVISION } from "../../../core/kernel/ai-settings-revision.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import { waitingFor, wokenJobs } from "../../../core/kernel/job-waiting.ts";
import type { SettingsPorts } from "../../../core/kernel/ports.ts";
import { grokBotChosenWrite, grokBotSaved } from "../../../core/kernel/provider-saved.ts";
import { jobs } from "../../../core/kernel/schema.ts";
import { holdsBot, loadAiConfig } from "./ai-load.ts";
import { abandonedTasks } from "./bot-task-rows.ts";
import { grokBotConnection, unreadyAsProvider } from "./grok-bot-ready.ts";

export interface BotFirst {
  readonly kind: "bot-first";
  readonly code: ReturnType<typeof unreadyAsProvider>;
}

export function leaveGrokBotWrites(db: Database, now: number): JobWrites {
  return [
    abandonedTasks(db, X_INTAKE_TASK),
    wokenJobs(db, now, waitingFor(GROK_BOT_WAIT), ne(jobs.kind, "fetch")),
  ];
}

type PreparedBot = BotFirst | { readonly guard: SQL; readonly writes: JobWrites };

export async function preparedBot(ports: SettingsPorts): Promise<PreparedBot> {
  const connection = await grokBotConnection(ports);

  if (connection.kind === "unready") {
    return { kind: "bot-first", code: unreadyAsProvider(connection.reason) };
  }

  const loaded = await loadAiConfig(ports);

  return {
    guard: sql`${CURRENT_REVISION} = ${loaded.revision} and ${grokBotSaved()}`,
    writes: holdsBot(loaded.saved) ? [] : [grokBotChosenWrite(ports.db)],
  };
}
