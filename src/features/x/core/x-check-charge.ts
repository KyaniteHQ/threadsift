import { X_API_USAGE_READ_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { balanceMicrosOf } from "./x-api-credits.ts";
import { xApiSend } from "./x-api-request.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { checkReleased, checkReserved } from "./x-check-spend.ts";
import { batchNeedMicros, recordedRun } from "./x-check-state.ts";
import type { CheckRow, Fence } from "./x-check-state.ts";
import type { Wire } from "./x-check-wire.ts";

const OK = 200;

export async function balanceMicros(wire: Readonly<Wire>): Promise<number | null> {
  const { delivery } = await xApiSend({ ...wire, path: "/2/usage/credits" });

  return delivery.kind === "answered" && delivery.status === OK
    ? balanceMicrosOf(delivery.text)
    : null;
}

export function chargedMicros(
  row: Readonly<Pick<CheckRow, "balanceMicros" | "reservedMicros">>,
  after: number | null,
): number {
  if (row.balanceMicros === null || after === null) return row.reservedMicros;

  const measured = row.balanceMicros - after + X_API_USAGE_READ_MICROS;

  return Math.min(row.reservedMicros, Math.max(0, measured));
}

export async function settledReservation(
  db: Database,
  row: Readonly<Pick<CheckRow, "balanceMicros" | "reservedMicros" | "reservedDay">>,
  wire: Readonly<Wire> | null,
): Promise<void> {
  if (row.reservedMicros === 0 || row.reservedDay === null) return;

  const after = wire === null || row.balanceMicros === null ? null : await balanceMicros(wire);

  await checkReleased(db, row.reservedDay, row.reservedMicros - chargedMicros(row, after));
}

export type Reserved = "reserved" | "over-limit" | "superseded";

export async function reservedBatch(
  db: Database,
  fence: Readonly<Fence>,
  request: Readonly<{ ids: number; limitMicros: number; now: number }>,
): Promise<Reserved> {
  const day = utcDayOf(request.now);
  const micros = batchNeedMicros(request.ids);

  if (!(await checkReserved(db, day, micros, request.limitMicros))) return "over-limit";

  if (await recordedRun(db, fence, { now: request.now, reservation: { micros, day } })) {
    return "reserved";
  }

  await checkReleased(db, day, micros);

  return "superseded";
}
