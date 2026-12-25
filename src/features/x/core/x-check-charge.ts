import { X_API_USAGE_READ_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { CREDITS_PATH, balanceMicrosOf } from "./x-api-credits.ts";
import { utcDayOf } from "./x-api-spend.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { checkReleased, checkReserved } from "./x-check-spend.ts";
import { batchNeedMicros, recordedRun } from "./x-check-state.ts";
import type { CheckRow, Fence } from "./x-check-state.ts";
import { sentOver } from "./x-check-wire.ts";
import type { Wire } from "./x-check-wire.ts";

const OK = 200;

export async function balanceMicros(wire: Readonly<Wire>): Promise<number | null> {
  const { delivery } = await sentOver(wire, { path: CREDITS_PATH });

  return delivery.kind === "answered" && delivery.status === OK
    ? balanceMicrosOf(delivery.text)
    : null;
}

function chargedMicros(
  row: Readonly<Pick<CheckRow, "balanceMicros" | "reservedMicros">>,
  after: number | null,
): number {
  if (row.balanceMicros === null || after === null || after > row.balanceMicros) {
    return row.reservedMicros;
  }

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

export interface Reservation {
  readonly micros: number;
  readonly day: string;
}

export function reservationOf(ids: number, now: number): Reservation {
  return { micros: batchNeedMicros(ids), day: utcDayOf(now) };
}

function releasedReservation(db: Database, { micros, day }: Readonly<Reservation>) {
  return checkReleased(db, day, micros);
}

export async function reservedBatch(
  db: Database,
  fence: Readonly<Fence>,
  request: Readonly<{ reservation: Reservation; limitMicros: number; now: number }>,
  lease: Readonly<CheckLease>,
): Promise<Reserved> {
  const { reservation, limitMicros, now } = request;

  const reserving = await checkReserved(
    db,
    reservation.day,
    reservation.micros,
    limitMicros,
    lease,
  );

  if (reserving !== "reserved") return reserving === "lost" ? "superseded" : reserving;

  if (await recordedRun(db, fence, { now, reservation }, lease)) return "reserved";

  await releasedReservation(db, reservation);

  return "superseded";
}
