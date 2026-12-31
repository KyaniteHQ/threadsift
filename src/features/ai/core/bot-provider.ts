import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { abandonedBotTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/ai-provider-contract.ts";
import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { wokenWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { AiPorts } from "../../../core/kernel/ports.ts";
import { grokBotSaved } from "../../../core/kernel/provider-saved.ts";
import { holdsBot, loadAiConfig } from "./ai-load.ts";
import { settingsAsLoaded } from "./ai-settings-revision.ts";
import { grokBotConnection, unreadyAsSave } from "./grok-bot-ready.ts";
import { chosenProviderWrite } from "./provider-row.ts";

export interface BotFirst {
  readonly kind: "bot-first";
  readonly code: ReturnType<typeof unreadyAsSave>;
}

export function leaveGrokBotWrites(db: Database, now: number): JobWrites {
  return [
    abandonedBotTasks(db, X_INTAKE_TASK),
    wokenWaits(db, GROK_BOT_WAIT, now, { except: "fetch" }),
  ];
}

export interface PreparedSave {
  readonly guard: SQL;
  readonly writes: JobWrites;
}

export async function preparedBot(ports: AiPorts): Promise<PreparedSave | BotFirst> {
  const connection = await grokBotConnection(ports);

  if (connection.kind === "unready") {
    return { kind: "bot-first", code: unreadyAsSave(connection.reason) };
  }

  const loaded = await loadAiConfig(ports);

  return {
    guard: sql`${settingsAsLoaded(loaded.revision)} and ${grokBotSaved()}`,
    writes: holdsBot(loaded.saved)
      ? []
      : [chosenProviderWrite(ports.db, { provider: GROK_BOT_PROVIDER })],
  };
}
