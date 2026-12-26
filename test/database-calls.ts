import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseSync } from "node:sqlite";

import { sql } from "drizzle-orm";

import { watchedStatements } from "./database-connection.ts";
import type { Instance } from "./instance.ts";

const JOB_CLAIM = `update "jobs" set "state" = 'running'`;

const BATCH_ENDS = new Set(["COMMIT", "ROLLBACK"]);

export async function countedCalls({ core }: Instance) {
  const counting = new AsyncLocalStorage<true>();
  const calls: Array<Array<string>> = [];
  let connection: DatabaseSync | null = null;
  let batch: Array<string> | null = null;

  const watch = watchedStatements((ran) => {
    if (counting.getStore() !== true) return;

    connection ??= ran.database;

    if (ran.database !== connection) return;

    if (ran.sql === "BEGIN") {
      batch = [];
      calls.push(batch);
    } else if (BATCH_ENDS.has(ran.sql)) {
      batch = null;
    } else if (batch === null) {
      calls.push([ran.sql]);
    } else {
      batch.push(ran.sql);
    }
  });

  const during = <Result>(run: () => Promise<Result>): Promise<Result> => counting.run(true, run);

  await during(async () => {
    await core.db.all(sql`select 1`);
  });
  calls.length = 0;

  return {
    during,
    firstStatements: (): ReadonlyArray<string> =>
      calls.flatMap(([first = ""]) => (first.startsWith(JOB_CLAIM) ? [] : [first])),
    [Symbol.dispose]: () => {
      watch[Symbol.dispose]();
    },
  };
}
