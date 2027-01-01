import { and, count, desc, eq, gte, sql } from "drizzle-orm";

import { DAY_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, xApiSpend, xChecks } from "../../../core/schema/schema.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { tokenSaved } from "./x-api-token.ts";
import { owedXRead } from "./x-owed-reads.ts";

const BALANCE_GOOD_MS = 2 * DAY_MS;

const SPEND_DAYS = 7;

const WARNED_DAYS = 14;

export function xReadsWaiting(db: Database) {
  return db
    .select({ cause: items.xNote, waiting: count() })
    .from(items)
    .where(owedXRead())
    .groupBy(items.xNote)
    .orderBy(desc(count()));
}

export function xCreditRead(db: Database, now: number) {
  const firstDay = utcDayOf(now - (SPEND_DAYS - 1) * DAY_MS);

  return db
    .select({
      balance: xChecks.balanceMicros,
      spent: sql<number>`(select coalesce(sum(${xApiSpend.micros} + ${xApiSpend.checkMicros}), 0) from ${xApiSpend} where ${gte(xApiSpend.day, firstDay)})`,
    })
    .from(xChecks)
    .where(
      and(
        eq(xChecks.trigger, "schedule"),
        gte(xChecks.startedAt, now - BALANCE_GOOD_MS),
        tokenSaved(),
      ),
    );
}

type Credit = Awaited<ReturnType<typeof xCreditRead>>[number];

export function creditDaysLeft(credit: Credit | undefined): number | null {
  if (credit === undefined || credit.balance === null) return null;

  if (credit.balance <= 0) return 0;

  const days = (credit.balance * SPEND_DAYS) / credit.spent;

  return days > WARNED_DAYS ? null : Math.max(1, Math.floor(days));
}
