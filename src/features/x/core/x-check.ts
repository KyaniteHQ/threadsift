import { startedBatch } from "./x-check-batch.ts";
import { requireCheckLease, underCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { continuedManual } from "./x-check-manual.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { due } from "./x-check-slice.ts";
import { checkRead } from "./x-check-state.ts";
import { steppedBatch } from "./x-check-step.ts";

export { startedManual as checkNow } from "./x-check-manual.ts";
export { resetCheckProgress } from "./x-check-state.ts";

export async function checkedUnderLease(
  ports: Readonly<CheckPorts>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const [[manual], [row]] = await ports.db.batch([
    checkRead(ports.db, "manual"),
    checkRead(ports.db, "schedule"),
  ]);

  if (manual?.state === "running") await continuedManual(ports, manual, now, lease);

  await requireCheckLease(ports.db, lease);

  if (row?.state === "running") return steppedBatch(ports, row, now, lease);

  if (!due(row, now)) return;

  return startedBatch(ports, row, now, lease);
}

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  await underCheckLease(ports.db, now, (lease) => checkedUnderLease(ports, now, lease));
}
