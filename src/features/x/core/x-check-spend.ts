import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import { xApiSpend } from "../../../core/kernel/schema.ts";
import { checkLeaseHeld, holdsCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";

export type Reserving = "reserved" | "over-limit" | "lost";

export async function checkSpentOn(db: Database, day: string): Promise<number> {
  const [row] = await db
    .select({ micros: xApiSpend.checkMicros })
    .from(xApiSpend)
    .where(sql`${xApiSpend.day} = ${day}`);

  return row?.micros ?? 0;
}

export async function checkRoomOn(db: Database, day: string, limitMicros: number): Promise<number> {
  return Math.max(0, limitMicros - (await checkSpentOn(db, day)));
}

export async function checkReserved(
  db: Database,
  day: string,
  micros: number,
  limitMicros: number,
  lease: Readonly<CheckLease>,
): Promise<Reserving> {
  const room = sql`coalesce((select ${xApiSpend.checkMicros} from ${xApiSpend} where ${xApiSpend.day} = ${day}), 0) <= ${limitMicros - micros}`;
  const reserved = await guardedBatch(db, sql`${room} and ${holdsCheckLease(lease)}`, [
    db
      .insert(xApiSpend)
      .values({ day, checkMicros: micros })
      .onConflictDoUpdate({
        target: xApiSpend.day,
        set: { checkMicros: sql`${xApiSpend.checkMicros} + ${micros}` },
      }),
  ]);

  if (reserved) return "reserved";

  return (await checkLeaseHeld(db, lease)) ? "over-limit" : "lost";
}

export async function checkReleased(db: Database, day: string, micros: number): Promise<void> {
  if (micros <= 0) return;

  await db
    .update(xApiSpend)
    .set({ checkMicros: sql`max(0, ${xApiSpend.checkMicros} - ${micros})` })
    .where(sql`${xApiSpend.day} = ${day}`);
}
