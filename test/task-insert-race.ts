import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";

import type { Instance } from "./instance.ts";

const TASK_INSERT = /^insert into "ai_tasks"/u;

export async function beforeTaskInsert<Written, Ran>(
  t: TestContext,
  instance: Instance,
  { write, run }: Readonly<{ write: () => Promise<Written>; run: () => Promise<Ran> }>,
): Promise<{ readonly admitted: boolean }> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let written = false;
  let admitted = false;
  const wrapped = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const inserts = args[0].some(
      (query) => is(query, SQLiteInsertBase) && TASK_INSERT.test(query.toSQL().sql),
    );

    if (!inserts || written) return batch(...args);

    written = true;
    await write();

    const results = await batch(...args);

    admitted = true;
    return results;
  });

  try {
    await run();
    assert.ok(written, "the run inserted no AI task");

    return { admitted };
  } finally {
    wrapped.mock.restore();
  }
}
