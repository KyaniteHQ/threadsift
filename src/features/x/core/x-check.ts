import { startedBatch } from "./x-check-batch.ts";
import { requireCheckLease, underCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { continuedManual, startedManual } from "./x-check-manual.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { due } from "./x-check-slice.ts";
import { checkRow } from "./x-check-state.ts";
import { steppedBatch } from "./x-check-step.ts";

export { checkView } from "./x-check-state.ts";

export async function checkedUnderLease(
  ports: Readonly<CheckPorts>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const manual = await checkRow(ports.db, "manual");

  if (manual?.state === "running") await continuedManual(ports, manual, now, lease);

  await requireCheckLease(ports.db, lease);

  const row = await checkRow(ports.db, "schedule");

  if (row?.state === "running") return steppedBatch(ports, row, now, lease);

  if (due(row, now)) await startedBatch(ports, now, lease);
}

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  await underCheckLease(ports.db, now, (lease) => checkedUnderLease(ports, now, lease));
}

export function checkNow(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  return startedManual(ports, now);
}
