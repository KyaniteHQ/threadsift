import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteDeleteBase, SQLiteUpdateBase } from "drizzle-orm/sqlite-core";

import type { Instance } from "./instance.ts";

type Database = Instance["core"]["db"];

type Batch = Parameters<Database["batch"]>[0];

export type BatchChange = (queries: Batch) => Promise<Batch>;

const holds = (queries: Batch, text: string) =>
  queries.some(
    (query) =>
      (is(query, SQLiteUpdateBase) || is(query, SQLiteDeleteBase)) &&
      query.toSQL().sql.includes(text),
  );

export async function atBatch<Result>(
  t: TestContext,
  db: Database,
  { holding, change }: Readonly<{ holding: string; change: BatchChange }>,
  act: () => Promise<Result>,
): Promise<Result> {
  const batch = db.batch.bind(db);
  let reached = false;
  const wrapped = t.mock.method(db, "batch", async (queries: Batch) => {
    if (reached || !holds(queries, holding)) return batch(queries);

    reached = true;

    return batch(await change(queries));
  });

  try {
    const result = await act();

    assert.ok(reached, `the request sends a batch with ${holding}`);

    return result;
  } finally {
    wrapped.mock.restore();
  }
}

export function beforeBatch<Result>(
  t: TestContext,
  db: Database,
  { holding, event }: Readonly<{ holding: string; event: () => Promise<void> }>,
  act: () => Promise<Result>,
): Promise<Result> {
  return atBatch(
    t,
    db,
    {
      holding,
      change: async (queries) => {
        await event();

        return queries;
      },
    },
    act,
  );
}
