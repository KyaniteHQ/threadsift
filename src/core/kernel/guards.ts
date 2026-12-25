import { notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { check, integer, sqliteTable } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type { Database } from "./database.ts";

const REFUSALS = ["write", "restore", "outcome", "budget"] as const;

type Refusal = (typeof REFUSALS)[number];

const REFUSED_AS: Readonly<Record<Refusal, number>> = {
  write: 0,
  restore: 2,
  outcome: 3,
  budget: 4,
};

const refusedAs = (refusal: Refusal) => sql.raw(String(REFUSED_AS[refusal]));

export const guards = sqliteTable(
  "guards",
  {
    ok: integer("ok").notNull(),
  },
  (table) =>
    REFUSALS.map((refusal) =>
      check(`guards_${refusal}`, sql`${table.ok} <> ${refusedAs(refusal)}`),
    ),
);

function failedCheck(refusal: Refusal): RegExp {
  return new RegExp(
    `CHECK constraint failed: (?:guards_${refusal}|ok <> ${REFUSED_AS[refusal]})(?:: SQLITE_[^\\n]*)?$`,
    "u",
  );
}

const MATCHED_AT: Readonly<Record<Refusal, number>> = {
  write: 0,
  restore: 1,
  budget: 2,
  outcome: 3,
};

const FAILED_CHECKS = REFUSALS.toSorted(
  (first, second) => MATCHED_AT[first] - MATCHED_AT[second],
).map((refusal) => [refusal, failedCheck(refusal)] as const);

export function holdsNoRow(db: Database, table: SQLiteTable, matching: Readonly<SQLWrapper>) {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(table)
      .where(sql`${matching}`),
  );
}

export function insertGuard(
  db: Database,
  condition: Readonly<SQLWrapper>,
  refusal: Refusal = "write",
) {
  return db.insert(guards).select(
    db
      .select({
        ok: sql<number>`case count(*) when 1 then 1 else ${refusedAs(refusal)} end`.as("ok"),
      })
      .from(sql`(select 1)`)
      .where(sql`${condition}`),
  );
}

export async function guardHolds(db: Database, condition: Readonly<SQLWrapper>): Promise<boolean> {
  const [current] = await db
    .select({ ok: sql<number>`count(*)` })
    .from(sql`(select 1)`)
    .where(sql`${condition}`);

  return current?.ok === 1;
}

function innermostError(cause: unknown): Error | null {
  const seen = new Set<Error>();
  let innermost: Error | null = null;

  for (let link = cause; link instanceof Error && !seen.has(link); link = link.cause) {
    seen.add(link);
    innermost = link;
  }

  return innermost;
}

export function refusedBy(cause: unknown, refusal: Readonly<RegExp>): boolean {
  const database = innermostError(cause);

  return database !== null && refusal.test(database.message);
}

function refusalOf(cause: unknown): Refusal | null {
  return FAILED_CHECKS.find(([, failed]) => refusedBy(cause, failed))?.[0] ?? null;
}

export function refusedWith(cause: unknown, refusal: Refusal): boolean {
  return refusalOf(cause) === refusal;
}

export function refusedByGuard(cause: unknown): boolean {
  return refusalOf(cause) !== null;
}

export async function answeringRefusal<Result, const Answer>(
  refusal: Refusal,
  run: () => Promise<Result>,
  answer: Answer,
): Promise<Result | Answer> {
  try {
    return await run();
  } catch (error) {
    if (refusalOf(error) !== refusal) throw error;

    return answer;
  }
}

export function unlessRefused<Result>(run: () => Promise<Result>): Promise<Result | null> {
  return answeringRefusal("write", run, null);
}

export function guardedWrites<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  condition: Readonly<SQLWrapper>,
  writes: Writes,
) {
  return [insertGuard(db, condition), ...writes, db.delete(guards)] as const;
}

export async function guardedResults(
  db: Database,
  condition: Readonly<SQLWrapper>,
  writes: ReadonlyArray<BatchItem<"sqlite">>,
): Promise<ReadonlyArray<unknown> | null> {
  const results = await unlessRefused(() => db.batch(guardedWrites(db, condition, writes)));

  return results === null ? null : results.slice(1, -1);
}

export async function guardedBatch(
  db: Database,
  condition: Readonly<SQLWrapper>,
  writes: ReadonlyArray<BatchItem<"sqlite">>,
): Promise<boolean> {
  return (await guardedResults(db, condition, writes)) !== null;
}

export function guardedWrite<Write extends BatchItem<"sqlite">>(
  db: Database,
  condition: Readonly<SQLWrapper>,
  write: Write,
  rest: ReadonlyArray<BatchItem<"sqlite">>,
): Promise<Write["_"]["result"] | null> {
  return unlessRefused(async () => {
    const [, result] = await db.batch(guardedWrites(db, condition, [write, ...rest] as const));

    return result;
  });
}
