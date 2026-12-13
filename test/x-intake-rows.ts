import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";

import { drizzle } from "drizzle-orm/sqlite-proxy";
import { z } from "zod";

import { batchTo, proxyTo } from "../src/targets/node/database.ts";
import type { Instance } from "./instance.ts";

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

export function countedDatabaseCalls(t: TestContext, instance: Instance) {
  const sqlite = new DatabaseSync(instance.databaseFile, { timeout: 5000 });
  const forward = proxyTo(sqlite);
  const forwardBatch = batchTo(sqlite);
  const inside = new AsyncLocalStorage<true>();
  let calls = 0;
  const counting = drizzle(
    (...args: Parameters<typeof forward>) => {
      calls += 1;

      return forward(...args);
    },
    (...args: Parameters<typeof forwardBatch>) => {
      calls += 1;

      return forwardBatch(...args);
    },
  );
  const { db, jobs } = instance.core;
  const counted = () => inside.getStore() === true;
  const select = db.select.bind(db);
  const insert = db.insert.bind(db);
  const update = db.update.bind(db);
  const remove = db.delete.bind(db);
  const batch = db.batch.bind(db);
  const run = db.run.bind(db);
  const enqueue = jobs.enqueue.bind(jobs);
  const wake = jobs.wake.bind(jobs);

  t.mock.method(db, "select", (...args: Parameters<typeof select>) =>
    counted() ? counting.select(...args) : select(...args),
  );
  t.mock.method(db, "insert", (...args: Parameters<typeof insert>) =>
    counted() ? counting.insert(...args) : insert(...args),
  );
  t.mock.method(db, "update", (...args: Parameters<typeof update>) =>
    counted() ? counting.update(...args) : update(...args),
  );
  t.mock.method(db, "delete", (...args: Parameters<typeof remove>) =>
    counted() ? counting.delete(...args) : remove(...args),
  );
  t.mock.method(db, "batch", (...args: Parameters<typeof batch>) =>
    counted() ? counting.batch(...args) : batch(...args),
  );
  t.mock.method(db, "run", (...args: Parameters<typeof run>) =>
    counted() ? counting.run(...args) : run(...args),
  );
  t.mock.method(jobs, "enqueue", (...args: Parameters<typeof enqueue>) =>
    inside.exit(() => enqueue(...args)),
  );
  t.mock.method(jobs, "wake", (...args: Parameters<typeof wake>) => {
    inside.exit(() => {
      wake(...args);
    });
  });
  t.after(() => {
    sqlite.close();
  });

  return async <Value>(work: () => Promise<Value>) => {
    const before = calls;
    const value = await inside.run(true, work);

    return { value, calls: calls - before };
  };
}
