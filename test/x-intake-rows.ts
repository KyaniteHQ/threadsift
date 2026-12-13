import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { invocationBudget } from "../src/features/x/core/x-check-budget.ts";
import { storedPostIds } from "../src/features/x/core/x-check-ids.ts";
import { resumedManual } from "../src/features/x/core/x-check-manual.ts";
import type { Looking } from "../src/features/x/core/x-check-manual.ts";
import { checkRow, ownedRun } from "../src/features/x/core/x-check-state.ts";
import type { CheckRow } from "../src/features/x/core/x-check-state.ts";
import { appliedDownload, steppedBatch } from "../src/features/x/core/x-check-step.ts";
import type { Instance } from "./instance.ts";

export type { CheckRow };

const ALL_TABLES = [
  "items",
  "jobs",
  "ai_tasks",
  "thread_comments",
  "digests",
  "x_verifications",
] as const;

export const PUBLISHED_TABLES = ["items", "thread_comments", "digests", "x_verifications"] as const;

export function stored(instance: Instance, tables: ReadonlyArray<string> = ALL_TABLES): string {
  return JSON.stringify(
    tables.map((table) =>
      instance.database.rows(z.looseObject({}), `select * from ${table} order by 1`),
    ),
  );
}

const ItemRowSchema = z.object({
  reason: z.string().nullable(),
  fetch_result: z.string().nullable(),
  pending_digest: z.string().nullable(),
  generation: z.number(),
});

export function itemRow(instance: Instance, id: number) {
  const [row] = instance.database.rows(
    ItemRowSchema,
    "select reason, fetch_result, pending_digest, generation from items where id = ?",
    id,
  );

  if (row === undefined) throw new Error(`no Item ${String(id)}`);

  return row;
}

const ThreadRepliesSchema = z.object({
  post: z.object({ replies: z.number().nullable() }),
  replies: z.array(z.object({ id: z.string() })),
});

const VerificationRowSchema = z.object({
  revision: z.number(),
  thread: z.string().transform((text) => ThreadRepliesSchema.parse(JSON.parse(text))),
  digest: z.string().nullable(),
  judged: z.string(),
});

export function verificationRow(instance: Instance, itemId: number) {
  const [row] = instance.database.rows(
    VerificationRowSchema,
    "select revision, thread, digest, judged from x_verifications where item_id = ?",
    itemId,
  );

  return row;
}

export function verifyJobStates(instance: Instance, itemId: number) {
  return instance.database.rows(
    z.object({ id: z.number(), state: z.string() }),
    "select id, state from jobs where item_id = ? and kind = 'x_verify'",
    itemId,
  );
}

export function commentCount(instance: Instance, itemId: number): number {
  return instance.database.count(
    "select count(*) as n from thread_comments where item_id = ?",
    itemId,
  );
}

const LoggedSchema = z.looseObject({
  event: z.string(),
  taskId: z.number(),
  itemId: z.number(),
  refusals: z.number(),
  issues: z.string(),
});

export function refusalsIn(lines: ReadonlyArray<string>) {
  return lines.flatMap((line) =>
    line.includes("grok-bot-answer-refused") ? [LoggedSchema.parse(JSON.parse(line))] : [],
  );
}

async function instanceConnection(t: TestContext, instance: Instance): Promise<DatabaseSync> {
  const opened = t.mock.method(DatabaseSync.prototype, "prepare");
  await instance.core.db.run(sql`select 1`);
  const connection = opened.mock.calls.at(-1)?.this;
  opened.mock.restore();

  if (!(connection instanceof DatabaseSync)) {
    throw new TypeError("The Instance's database was not reached");
  }

  return connection;
}

export async function countedDatabaseCalls(t: TestContext, instance: Instance) {
  const connection = await instanceConnection(t, instance);
  const inside = new AsyncLocalStorage<true>();
  const prepare = connection.prepare.bind(connection);
  const exec = connection.exec.bind(connection);
  const { jobs } = instance.core;
  const enqueue = jobs.enqueue.bind(jobs);
  const wake = jobs.wake.bind(jobs);
  const counted = () => inside.getStore() === true;
  let calls = 0;

  t.mock.method(connection, "prepare", (...args: Parameters<typeof prepare>) => {
    if (counted() && !connection.isTransaction) calls += 1;

    return prepare(...args);
  });
  t.mock.method(connection, "exec", (...args: Parameters<typeof exec>) => {
    if (counted() && args[0] === "BEGIN") calls += 1;

    exec(...args);
  });
  t.mock.method(jobs, "enqueue", (...args: Parameters<typeof enqueue>) =>
    inside.exit(() => enqueue(...args)),
  );
  t.mock.method(jobs, "wake", (...args: Parameters<typeof wake>) => {
    inside.exit(() => {
      wake(...args);
    });
  });

  return async <Value>(work: () => Promise<Value>) => {
    const before = calls;
    const value = await inside.run(true, work);

    return { value, calls: calls - before };
  };
}

export const HOLD_LIBRARY =
  "insert into restores (id, state, phase, restored, bytes, parts, part_bytes, created_at, updated_at) values (1, 'running', 'tables', '{}', 1, 1, 1, 1, 1)";

const RUNNING_DAILY_CHECK =
  "insert or replace into x_checks (id, trigger, run, state, job_id, job_name, started_at, touched_at, ids) values (1, 'schedule', ?, 'running', 'job', 'daily', ?, ?, ?)";

const DailyCheckSchema = z.object({
  state: z.string(),
  looked: z.number(),
  removed: z.number(),
  refreshed: z.number(),
  cursor: z.string().nullable(),
});

export type DailyCheckCounts = z.infer<typeof DailyCheckSchema>;

export function startedDailyCheck(instance: Instance, ids: number): void {
  const now = Date.now();

  instance.database.exec(RUNNING_DAILY_CHECK, crypto.randomUUID(), now, now, ids);
}

export function dailyCheckCounts(instance: Instance, id = 1): DailyCheckCounts {
  const [row] = instance.database.rows(
    DailyCheckSchema,
    "select state, looked, removed, refreshed, cursor from x_checks where id = ?",
    id,
  );

  if (row === undefined) throw new Error("no daily check row");

  return row;
}

export function storedXPostIds(instance: Instance): Promise<ReadonlyArray<string>> {
  return storedPostIds(instance.core.db);
}

export interface DailyStep {
  readonly queries?: number;
  readonly holdAfter?: { readonly t: TestContext; readonly removed: number };
  readonly read?: CheckRow | undefined;
  readonly onTaken?: (read: CheckRow | undefined) => void;
}

export async function steppedDailyCheck(
  instance: Instance,
  results: ReadonlyArray<{ readonly id: string; readonly action: string }>,
  { queries, holdAfter, read, onTaken }: DailyStep = {},
): Promise<boolean> {
  const { db } = instance.core;
  const row = read ?? (await checkRow(db, "schedule"));

  if (row?.state !== "running") return false;

  const owned = await ownedRun(db, row, Date.now());

  if (owned === null) return false;

  onTaken?.(await checkRow(db, "schedule"));

  const batch = db.batch.bind(db);
  const holding = holdAfter?.t.mock.method(
    db,
    "batch",
    async (...args: Parameters<typeof batch>) => {
      const answer = await batch(...args);

      if (dailyCheckCounts(instance).removed >= holdAfter.removed) {
        instance.database.exec(`${HOLD_LIBRARY} on conflict do nothing`);
      }

      return answer;
    },
  );
  const budget = invocationBudget(queries);

  await appliedDownload(
    { ports: instance.core, token: null, budget, ...owned },
    results,
    Date.now(),
  );

  if (holding !== undefined) {
    holding.mock.restore();
    instance.database.exec("delete from restores where id = 1");
  }

  return true;
}

export async function dailyWithdrawal(instance: Instance, statusId: string) {
  startedDailyCheck(instance, 1);
  await steppedDailyCheck(instance, [{ id: statusId, action: "delete" }]);

  return dailyCheckCounts(instance);
}

export async function steppedScheduled(instance: Instance): Promise<void> {
  const row = await checkRow(instance.core.db, "schedule");

  if (row !== undefined) await steppedBatch(instance.core, row, Date.now(), invocationBudget());
}

const RUNNING_CHECK_NOW =
  "insert or replace into x_checks (id, trigger, run, state, started_at, touched_at, ids, cursor) values (2, 'manual', ?, 'running', ?, ?, ?, ?)";

export function startedCheckNow(
  instance: Instance,
  ids: number,
  cursor: string | null = null,
): void {
  const now = Date.now();

  instance.database.exec("delete from x_check_lookups");
  instance.database.exec(RUNNING_CHECK_NOW, crypto.randomUUID(), now, now, ids, cursor);
}

export async function answeredCheckNow(
  instance: Instance,
  lookup: Looking["lookup"],
  turns = 60,
): Promise<void> {
  const { db } = instance.core;
  const row = await checkRow(db, "manual");
  const owned = row?.state === "running" ? await ownedRun(db, row, Date.now()) : null;

  if (turns === 0 || owned === null) return;

  await resumedManual(
    {
      ports: instance.core,
      fence: owned.fence,
      budget: invocationBudget(),
      deadline: Infinity,
      lookup,
    },
    owned.row.cursor,
  );
  await answeredCheckNow(instance, lookup, turns - 1);
}
