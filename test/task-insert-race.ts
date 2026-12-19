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
): Promise<void> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let written = false;
  const wrapped = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const inserts = args[0].some(
      (query) => is(query, SQLiteInsertBase) && TASK_INSERT.test(query.toSQL().sql),
    );

    if (inserts && !written) {
      written = true;
      await write();
    }

    return batch(...args);
  });

  try {
    await run();
    assert.ok(written, "the run inserted no AI task");
  } finally {
    wrapped.mock.restore();
  }
}
