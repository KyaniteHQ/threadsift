import {
  RESTORE_DIRECTORY_ENTRIES,
  RESTORE_ROW_BYTES,
} from "../../core/contract/restore-contract.ts";
import { report } from "../../core/kernel/failure-log.ts";
import type { Ports } from "../../core/kernel/ports.ts";
import type { LogRecovery } from "../../features/access/core/log-recovery.ts";
import { portsOf } from "../shared/ports.ts";
import { settingsOf } from "../shared/settings.ts";
import type { OpenDatabase } from "./database.ts";
import type { NodeEnvironment } from "./environment.ts";
import { dataFileStore } from "./file-store.ts";
import { JobLoop, STOP_BUDGET_MS } from "./job-loop.ts";
import { nodeNetwork } from "./network.ts";
import { startOperatorCode } from "./operator-code.ts";
import { threadPageReader } from "./page-reader.ts";
import { logRecoveryOf, setupCodeOf } from "./setup-code.ts";
import { vaultFolder } from "./vault-folder.ts";

interface NodeRuntime {
  readonly ports: Ports;
  readonly logRecovery: LogRecovery | null;
  readonly stopBudgetMs: number;
  readonly stop: () => Promise<void>;
}

export async function startNode(
  { db, jobsDb, newestMigration }: Omit<OpenDatabase, "close">,
  { dataDir, variables, resetCodeInLog, operator: operatorOptions }: Readonly<NodeEnvironment>,
): Promise<NodeRuntime> {
  const settings = settingsOf(variables);
  if (settings.demoMode) report("demo-mode", {});
  const operator = settings.demoMode ? null : await startOperatorCode(operatorOptions);
  const loop = new JobLoop(
    () => ports,
    () => ({ ...ports, db: jobsDb }),
  );
  const pages = threadPageReader();

  const ports = await portsOf(
    {
      ...settings,
      setupCode: settings.demoMode ? undefined : await setupCodeOf(db, settings.setupCode),
    },
    {
      limits: {
        configHome: "environment",
        newestMigration,
        restoreRowLimit: RESTORE_ROW_BYTES.container,
        restoreEntryLimit: RESTORE_DIRECTORY_ENTRIES.container,
      },
      db,
      files: dataFileStore(dataDir),
      sizedBody: (body) => body,
      network: nodeNetwork,
      vaultFolder,
      pages,
      jobs: loop.queue,
      fetchers: operator?.fetchers ?? [],
      ai: {
        publicOnly: false,
        request: fetch,
        binding: null,
        cli: operator?.cli ?? [],
        unavailable: operator?.unavailable ?? [],
      },
    },
  );

  await loop.start();

  return {
    ports,
    logRecovery: logRecoveryOf(resetCodeInLog && !settings.demoMode),
    stopBudgetMs: STOP_BUDGET_MS,
    stop: async () => {
      const drained = loop.stop();

      operator?.stop();
      await drained;
      pages.stop();
    },
  };
}
