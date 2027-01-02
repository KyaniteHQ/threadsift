import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  answeringRefusal,
  evenIfOvertaken,
  guardedBatch,
  insertGuard,
} from "../../../core/kernel/guards.ts";
import { xApiSettings, xApiSpend } from "../../../core/schema/schema.ts";
import { holdsOpenLibrary } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";

type Reserving = "reserved" | "over-limit" | "lost";

export async function checkSpentOn(db: Database, day: string): Promise<number> {
  const [row] = await db
    .select({ micros: xApiSpend.checkMicros })
    .from(xApiSpend)
    .where(sql`${xApiSpend.day} = ${day}`);

  return row?.micros ?? 0;
}

export function checkBudgetRead(db: Database, day: string) {
  return db
    .select({
      limitMicros: xApiSettings.checkLimitMicros,
      spentMicros: sql<number>`coalesce((select ${xApiSpend.checkMicros} from ${xApiSpend} where ${xApiSpend.day} = ${day}), 0)`,
    })
    .from(xApiSettings)
    .where(eq(xApiSettings.id, 1));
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
  recorded?: Readonly<{ holds: SQL; writes: JobWrites }>,
): Promise<Reserving> {
  const room = sql`coalesce((select ${xApiSpend.checkMicros} from ${xApiSpend} where ${xApiSpend.day} = ${day}), 0) <= ${limitMicros - micros}`;
  const reserved = await answeringRefusal(
    "budget",
    () =>
      guardedBatch(db, and(holdsOpenLibrary(db, lease), recorded?.holds) ?? sql`0`, [
        insertGuard(db, room, "budget"),
        db
          .insert(xApiSpend)
          .values({ day, checkMicros: micros })
          .onConflictDoUpdate({
            target: xApiSpend.day,
            set: { checkMicros: sql`${xApiSpend.checkMicros} + ${micros}` },
          }),
        ...(recorded?.writes ?? []),
      ]),
    null,
  );
  if (reserved === null) return "over-limit";
  return reserved ? "reserved" : "lost";
}

export function checkRelease(db: Database, day: string, micros: number) {
  return evenIfOvertaken(
    db
      .update(xApiSpend)
      .set({ checkMicros: sql`max(0, ${xApiSpend.checkMicros} - ${micros})` })
      .where(sql`${xApiSpend.day} = ${day}`),
  );
}

export async function checkReleased(db: Database, day: string, micros: number): Promise<void> {
  if (micros > 0) await checkRelease(db, day, micros);
}
