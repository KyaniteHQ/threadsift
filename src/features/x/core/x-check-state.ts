import { eq, sql } from "drizzle-orm";

import {
  X_API_POST_MICROS,
  type XCheckFailure,
  type XCheckView,
} from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { xChecks } from "../../../core/kernel/schema.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { storedPostCount } from "./x-check-ids.ts";
import { checkSpentOn } from "./x-check-spend.ts";

type CheckRow = typeof xChecks.$inferSelect;

export type Trigger = CheckRow["trigger"];

const ROW_ID: Readonly<Record<Trigger, number>> = { schedule: 1, manual: 2 };

function latestOf(rows: readonly (CheckRow | undefined)[]): CheckRow | undefined {
  return rows
    .flatMap((row) => (row === undefined ? [] : [row]))
    .toSorted((a, b) => b.startedAt - a.startedAt)[0];
}

export function checkRow(db: Database, trigger: Trigger): Promise<CheckRow | undefined> {
  return db
    .select()
    .from(xChecks)
    .where(eq(xChecks.id, ROW_ID[trigger]))
    .then(([row]) => row);
}

export async function startedRow(
  db: Database,
  run: Readonly<{ trigger: Trigger; jobId: string; now: number; ids: number }>,
): Promise<boolean> {
  const values = {
    state: "running",
    trigger: run.trigger,
    jobId: run.jobId,
    startedAt: run.now,
    endedAt: null,
    ids: run.ids,
    removed: 0,
    refreshed: 0,
    reason: null,
  } as const;
  const written = await db
    .insert(xChecks)
    .values({ id: ROW_ID.schedule, ...values })
    .onConflictDoUpdate({
      target: xChecks.id,
      set: values,
      setWhere: sql`${xChecks.state} <> 'running'`,
    })
    .returning({ id: xChecks.id });

  return written.length > 0;
}

export async function endedRow(
  db: Database,
  run: Readonly<{ trigger: Trigger; now: number; ids: number; jobId: string | null }>,
  outcome:
    | { readonly kind: "done"; readonly removed: number; readonly refreshed: number }
    | { readonly kind: "failed"; readonly reason: XCheckFailure; readonly removed?: number },
): Promise<void> {
  const ended = {
    state: outcome.kind,
    jobId: null,
    endedAt: run.now,
    removed: outcome.removed ?? 0,
    refreshed: outcome.kind === "done" ? outcome.refreshed : 0,
    reason: outcome.kind === "failed" ? outcome.reason : null,
  } as const;

  if (run.jobId === null) {
    await db
      .insert(xChecks)
      .values({
        id: ROW_ID[run.trigger],
        trigger: run.trigger,
        startedAt: run.now,
        ids: run.ids,
        ...ended,
      })
      .onConflictDoUpdate({
        target: xChecks.id,
        set: { trigger: run.trigger, startedAt: run.now, ids: run.ids, ...ended },
        setWhere: sql`${xChecks.state} <> 'running'`,
      });

    return;
  }

  await db
    .update(xChecks)
    .set(ended)
    .where(sql`${xChecks.id} = ${ROW_ID[run.trigger]} and ${xChecks.jobId} = ${run.jobId}`);
}

export async function checkView(db: Database, now: number): Promise<XCheckView> {
  const [scheduled, manual, storedPosts, spentTodayMicros] = await Promise.all([
    checkRow(db, "schedule"),
    checkRow(db, "manual"),
    storedPostCount(db),
    checkSpentOn(db, utcDayOf(now)),
  ]);
  const needMicros = storedPosts * X_API_POST_MICROS;
  const row = latestOf([scheduled, manual]);

  return row === undefined
    ? {
        state: "never",
        trigger: null,
        startedAt: null,
        endedAt: null,
        ids: 0,
        removed: 0,
        refreshed: 0,
        reason: null,
        storedPosts,
        needMicros,
        spentTodayMicros,
      }
    : {
        state: row.state,
        trigger: row.trigger,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        ids: row.ids,
        removed: row.removed,
        refreshed: row.refreshed,
        reason: row.reason,
        storedPosts,
        needMicros,
        spentTodayMicros,
      };
}
