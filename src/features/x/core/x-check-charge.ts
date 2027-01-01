import { X_API_USAGE_READ_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import { CREDITS_PATH, balanceOf } from "./x-api-credits.ts";
import { utcDayOf } from "./x-api-spend.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { checkRelease, checkReleased, checkReserved } from "./x-check-spend.ts";
import {
  batchNeedMicros,
  reservationHeld,
  reservationRecorded,
  reservationTaken,
  runLive,
} from "./x-check-state.ts";
import type { CheckRow, Fence, Reservation } from "./x-check-state.ts";
import { sentOver } from "./x-check-wire.ts";
import type { Wire } from "./x-check-wire.ts";

export async function balanceMicros(wire: Readonly<Wire>): Promise<number | null> {
  const { answer } = await sentOver(wire, { path: CREDITS_PATH });

  return answer.kind === "ok" ? (balanceOf(answer.text)?.micros ?? null) : null;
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

type EndedRow = Fence &
  Readonly<Pick<CheckRow, "balanceMicros" | "reservedMicros" | "reservedDay">>;

async function toRelease(row: Readonly<EndedRow>, wire: Readonly<Wire> | null): Promise<number> {
  const after = wire === null || row.balanceMicros === null ? null : await balanceMicros(wire);

  return row.reservedMicros - chargedMicros(row, after);
}

export async function settledReservation(
  db: Database,
  row: Readonly<EndedRow>,
  wire: Readonly<Wire> | null,
): Promise<void> {
  if (row.reservedMicros === 0 || row.reservedDay === null) return;

  const released = await toRelease(row, wire);

  await guardedBatch(db, reservationHeld(row), [
    checkRelease(db, row.reservedDay, released),
    reservationTaken(db, row),
  ]);
}

export async function leftReservationSettled(
  db: Database,
  row: Readonly<EndedRow>,
  wire: Readonly<Wire> | null,
): Promise<void> {
  if (row.reservedMicros === 0 || row.reservedDay === null) return;

  if (!(await guardedBatch(db, reservationHeld(row), [reservationTaken(db, row)]))) return;

  await checkReleased(db, row.reservedDay, await toRelease(row, wire));
}

export type Reserved = "reserved" | "over-limit" | "superseded";

export function reservationOf(ids: number, now: number): Reservation {
  return { micros: batchNeedMicros(ids), day: utcDayOf(now) };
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
    { holds: runLive(fence), writes: [reservationRecorded(db, fence, reservation, now)] },
  );

  return reserving === "lost" ? "superseded" : reserving;
}
