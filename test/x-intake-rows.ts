import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import type { Instance } from "./instance.ts";
import { closedJob, insertedXItem, openJobIds } from "./x-intake-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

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

const FETCHES = "kind = 'fetch' and item_id in (select value from json_each(?))";

function offlineXItem(instance: Instance, statusId: string): number {
  const itemId = insertedXItem(instance, statusId);
  instance.database.exec(
    "update items set original_url = ? where id = ?",
    `https://x.invalid/someone/status/${statusId}`,
    itemId,
  );

  return itemId;
}

export function stagedEdits(
  instance: Instance,
  uneditedId: string,
  statusIds: ReadonlyArray<string>,
) {
  const { database, core } = instance;
  const itemIds = [uneditedId, ...statusIds].map((statusId) => offlineXItem(instance, statusId));
  let run = "staged";
  database.exec(
    "insert into x_checks (id, trigger, run, state, job_id, job_name, started_at, touched_at, ids) values (1, 'schedule', ?, 'running', 'staged-job', 'threadsift-staged', ?, ?, ?)",
    run,
    Date.now(),
    Date.now(),
    statusIds.length,
  );

  const fence = () => ({ trigger: "schedule", run }) as const;
  const apply = (ids: ReadonlyArray<string>) =>
    appliedResults(
      core,
      ids.map((id) => ({ id, action: "rehydrate" })),
      Date.now(),
      fence(),
    );
  const fetchesOf = (ids: ReadonlyArray<number>) =>
    database.count(`select count(*) as n from jobs where ${FETCHES}`, JSON.stringify(ids));
  const finishFetches = () => {
    for (const jobId of itemIds.flatMap((itemId) => openJobIds(instance, itemId))) {
      closedJob(instance, jobId);
    }
  };

  return {
    fetches: () => fetchesOf(itemIds),
    fetchesOf,
    finishFetches,
    refresh: () => apply(statusIds),
    newRun: () => {
      finishFetches();
      run = `${run}-next`;
      database.exec("update x_checks set run = ?, cursor = null where id = 1", run);
    },
    endRun: () => {
      database.exec(
        "update x_checks set state = 'failed', ended_at = 1, reason = 'timed-out' where id = 1",
      );
    },
    replace: async (statusId: string) => {
      const [item] = database.rows(
        z.object({ id: z.number() }),
        "select id from items where normalized_url = ?",
        `https://x.com/i/status/${statusId}`,
      );
      await instance.send("DELETE", `/api/items/${String(item?.id)}`);
      const replacement = offlineXItem(instance, statusId);
      itemIds.push(replacement);
      await apply([statusId]);
      finishFetches();

      return replacement;
    },
  };
}

export async function heldAfterFirstFetch<Answer>(
  t: TestContext,
  instance: Instance,
  fetches: () => number,
  apply: () => Promise<Answer>,
): Promise<Answer> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let holding = false;
  const held = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const results = await batch(...args);

    if (!holding && fetches() > 0) {
      holding = true;
      instance.database.exec(HOLD_LIBRARY);
    }

    return results;
  });

  try {
    return await apply();
  } finally {
    held.mock.restore();
    instance.database.exec(RELEASE_LIBRARY);
  }
}

export async function beforeFirstBatch<Answer>(
  t: TestContext,
  instance: Instance,
  intervene: () => void | Promise<void>,
  apply: () => Promise<Answer>,
): Promise<Answer> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const applying = new AsyncLocalStorage<true>();
  let pending = true;
  const mocked = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (pending && applying.getStore() === true) {
      pending = false;
      await applying.exit(intervene);
    }

    return batch(...args);
  });

  try {
    return await applying.run(true, apply);
  } finally {
    mocked.mock.restore();
  }
}
