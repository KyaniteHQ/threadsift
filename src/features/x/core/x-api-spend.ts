import { and, eq, gt, gte, isNull, ne, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { X_API_BUDGET_WAIT } from "../../../core/contract/job-contract.ts";
import { maxSpendBefore } from "../../../core/contract/x-api-contract.ts";
import type { XApiResources } from "../../../core/contract/x-api-contract.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import { wokenWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  answeringRefusal,
  evenIfOvertaken,
  guardedBatch,
  insertGuard,
} from "../../../core/kernel/guards.ts";
import { jobIs } from "../../../core/schema/job-tables.ts";
import { jobs, xApiAnswers, xApiItemSpend, xApiSpend } from "../../../core/schema/schema.ts";
import { callEnded, callOpened } from "./x-api-answers.ts";
import type { CallEnd, PaidCall } from "./x-api-answers.ts";

const DAY_LENGTH = "YYYY-MM-DD".length;

export interface Charge extends XApiResources {
  readonly micros: number;
}

export function utcDayOf(now: number): string {
  return new Date(now).toISOString().slice(0, DAY_LENGTH);
}

export async function spentOn(db: Database, day: string): Promise<Omit<Charge, "media">> {
  const [row] = await db
    .select({ micros: xApiSpend.micros, posts: xApiSpend.posts, users: xApiSpend.users })
    .from(xApiSpend)
    .where(eq(xApiSpend.day, day));

  return { micros: row?.micros ?? 0, posts: row?.posts ?? 0, users: row?.users ?? 0 };
}

export async function itemSpentOn(db: Database, itemId: number, day: string): Promise<number> {
  const [row] = await db
    .select({ micros: xApiItemSpend.micros })
    .from(xApiItemSpend)
    .where(and(eq(xApiItemSpend.itemId, itemId), eq(xApiItemSpend.day, day)));

  return row?.micros ?? 0;
}

export function itemPaid(itemId: number | Readonly<SQLWrapper>, since?: string) {
  const paid = and(
    eq(xApiItemSpend.itemId, itemId),
    since === undefined ? undefined : gte(xApiItemSpend.day, since),
    gt(xApiItemSpend.micros, 0),
  );

  return sql`exists (select 1 from ${xApiItemSpend} where ${paid})`;
}

export async function otherCallRuns(db: Database, itemId: number): Promise<boolean> {
  const running = await db
    .select({ id: jobs.id })
    .from(jobs)
    .innerJoin(xApiAnswers, eq(xApiAnswers.jobId, jobs.id))
    .where(and(jobIs("running"), ne(jobs.itemId, itemId), isNull(xApiAnswers.answer)))
    .limit(1);

  return running.length > 0;
}

export interface ItemLimit {
  readonly id: number;
  readonly limitMicros: number;
}

export interface Reservation {
  readonly day: string;
  readonly worstMicros: number;
  readonly item: ItemLimit | null;
  readonly call?: PaidCall | undefined;
}

export function lessSpentThan(day: string, micros: number) {
  return sql`${dayMicros(day)} < ${micros}`;
}

function dayMicros(day: string) {
  return sql`coalesce((select ${xApiSpend.micros} from ${xApiSpend} where ${xApiSpend.day} = ${day}), 0)`;
}

function itemMicros(item: Readonly<ItemLimit>, day: string) {
  return sql`coalesce((select ${xApiItemSpend.micros} from ${xApiItemSpend} where ${xApiItemSpend.itemId} = ${item.id} and ${xApiItemSpend.day} = ${day}), 0)`;
}

function roomFor(reservation: Readonly<Reservation>, dayLimitMicros: number) {
  const { day, worstMicros, item } = reservation;
  const dayRoom = sql`${dayMicros(day)} <= ${maxSpendBefore(dayLimitMicros, worstMicros)}`;

  return item === null
    ? dayRoom
    : sql`${dayRoom} and ${itemMicros(item, day)} <= ${maxSpendBefore(item.limitMicros, worstMicros)}`;
}

export async function reserved(
  db: Database,
  reservation: Readonly<Reservation>,
  dayLimitMicros: number,
): Promise<boolean> {
  const { day, worstMicros, item, call } = reservation;
  const dayWrite = db
    .insert(xApiSpend)
    .values({ day, micros: worstMicros })
    .onConflictDoUpdate({
      target: xApiSpend.day,
      set: { micros: sql`${xApiSpend.micros} + ${worstMicros}` },
    });

  const writes = [
    dayWrite,
    ...(item === null
      ? []
      : [
          db
            .insert(xApiItemSpend)
            .values({ itemId: item.id, day, micros: worstMicros })
            .onConflictDoUpdate({
              target: [xApiItemSpend.itemId, xApiItemSpend.day],
              set: { micros: sql`${xApiItemSpend.micros} + ${worstMicros}` },
            }),
        ]),
  ];
  const room = roomFor(reservation, dayLimitMicros);

  if (call === undefined) return guardedBatch(db, room, writes);

  const held = await answeringRefusal(
    "budget",
    () =>
      guardedBatch(db, holding(call.job), [
        insertGuard(db, room, "budget"),
        ...writes,
        callOpened(db, call),
      ]),
    null,
  );

  if (held === false) throw new Error("The job lost its claim before a paid X API call");

  return held !== null;
}

export async function settled(
  db: Database,
  reservation: Readonly<Reservation>,
  charge: Readonly<Charge>,
  end: Readonly<CallEnd>,
): Promise<void> {
  const { day, worstMicros, item, call } = reservation;
  const change = charge.micros - worstMicros;
  const dayWrite = evenIfOvertaken(
    db
      .update(xApiSpend)
      .set({
        micros: sql`${xApiSpend.micros} + ${change}`,
        posts: sql`${xApiSpend.posts} + ${charge.posts}`,
        users: sql`${xApiSpend.users} + ${charge.users}`,
      })
      .where(eq(xApiSpend.day, day)),
  );

  await db.batch([
    dayWrite,
    ...(item === null
      ? []
      : [
          evenIfOvertaken(
            db
              .update(xApiItemSpend)
              .set({ micros: sql`${xApiItemSpend.micros} + ${change}` })
              .where(and(eq(xApiItemSpend.itemId, item.id), eq(xApiItemSpend.day, day))),
          ),
        ]),
    ...(call === undefined ? [] : callEnded(db, call, end)),
    ...(change < 0 ? [wokenWaits(db, X_API_BUDGET_WAIT, Date.now())] : []),
  ]);
}
