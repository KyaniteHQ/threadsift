import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";

import { refusedWith } from "../src/core/kernel/guards.ts";
import type { Instance } from "./instance.ts";

const TASK_INSERT = /^insert into "ai_tasks"/u;

export async function beforeTaskInsert<Written, Ran>(
  t: TestContext,
  instance: Instance,
  { write, run }: Readonly<{ write: () => Promise<Written>; run: () => Promise<Ran> }>,
): Promise<{ readonly admitted: boolean }> {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const attempts: Array<Promise<string>> = [];
  const wrapped = t.mock.method(db, "batch", (...args: Parameters<typeof batch>) => {
    const inserts = args[0].some(
      (query) => is(query, SQLiteInsertBase) && TASK_INSERT.test(query.toSQL().sql),
    );

    if (!inserts || attempts.length > 0) return batch(...args);

    const written = write();
    const inserted = written.then(() => batch(...args));

    attempts.push(
      written.then(
        () =>
          inserted.then(
            () => "admitted",
            (cause: unknown) => (refusedWith(cause, "write") ? "refused" : String(cause)),
          ),
        (cause: unknown) => `the write before the insert failed: ${String(cause)}`,
      ),
    );
    return inserted;
  });

  try {
    await run();

    const [attempt] = await Promise.all(attempts);

    assert.match(attempt ?? "the run inserted no AI task", /^(?:admitted|refused)$/u);

    return { admitted: attempt === "admitted" };
  } finally {
    wrapped.mock.restore();
  }
}
