import { startedBatch } from "./x-check-batch.ts";
import { continuedManual, startedManual } from "./x-check-manual.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { due } from "./x-check-slice.ts";
import { checkRow } from "./x-check-state.ts";
import { steppedBatch } from "./x-check-step.ts";

export { checkView } from "./x-check-state.ts";

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  const manual = await checkRow(ports.db, "manual");

  if (manual?.state === "running") await continuedManual(ports, manual, now);

  const row = await checkRow(ports.db, "schedule");

  if (row?.state === "running") return steppedBatch(ports, row, now);

  if (due(row, now)) await startedBatch(ports, now);
}

export function checkNow(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  return startedManual(ports, now);
}
