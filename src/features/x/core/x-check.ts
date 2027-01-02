import { sql } from "drizzle-orm";

import { loadXApi, tokenSaved } from "./x-api-token.ts";
import { startedBatch } from "./x-check-batch.ts";
import { leftReservationSettled } from "./x-check-charge.ts";
import { requireCheckLease, underCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { continuedManual } from "./x-check-manual.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { due } from "./x-check-slice.ts";
import { checkPending, checkRead, nextOf, nextRead } from "./x-check-state.ts";
import type { CheckRow } from "./x-check-state.ts";
import { steppedBatch } from "./x-check-step.ts";

export { startedManual as checkNow } from "./x-check-manual.ts";
export { resetCheckProgress } from "./x-check-state.ts";

async function leftReservationReleased(
  ports: Readonly<CheckPorts>,
  row: Readonly<CheckRow>,
  lease: Readonly<CheckLease>,
): Promise<void> {
  if (row.endedAt === null || row.reservedMicros === 0) return;

  const { auth } = await loadXApi(ports);

  await leftReservationSettled(
    ports.db,
    row,
    auth.kind === "token" ? wireOf(ports, auth.token, lease) : null,
  );
}

async function checkedUnderLease(
  ports: Readonly<CheckPorts>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<void> {
  const [[manual], [row], notes] = await ports.db.batch([
    checkRead(ports.db, "manual"),
    checkRead(ports.db, "schedule"),
    nextRead(ports.db),
  ]);

  if (manual?.state === "running") await continuedManual(ports, manual, now, lease);

  await requireCheckLease(ports.db, lease);

  if (row?.state === "running") return steppedBatch(ports, row, now, lease);

  if (row !== undefined) await leftReservationReleased(ports, row, lease);

  const next = nextOf(notes, row);

  if (!due(row, next, now)) return;

  return startedBatch(ports, { row, next }, now, lease);
}

export async function runXCheck(ports: Readonly<CheckPorts>, now: number): Promise<void> {
  await underCheckLease(
    ports.db,
    now,
    (lease) => checkedUnderLease(ports, now, lease),
    sql`${tokenSaved()} or ${checkPending()}`,
  );
}
