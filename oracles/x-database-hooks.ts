import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";

import type { Database } from "../src/core/kernel/database.ts";

export const CALLS_PER_READ = 5000;

export interface ProgressGuard {
  readonly database: (db: Database) => Database;
  readonly uncounted: <Value>(work: () => Promise<Value>) => Promise<Value>;
  readonly begin: () => void;
  readonly release: () => void;
  readonly tripped: () => string | null;
}

function hookBefore(
  db: Database,
  name: keyof Database,
  method: (...args: never) => object,
  hook: () => void,
): void {
  Object.defineProperty(db, name, {
    configurable: true,
    value: (...args: Parameters<typeof method>): object => {
      hook();

      return method(...args);
    },
  });
}

function counting(db: Database, count: () => void): Database {
  hookBefore(db, "select", db.select.bind(db), count);
  hookBefore(db, "selectDistinct", db.selectDistinct.bind(db), count);
  hookBefore(db, "insert", db.insert.bind(db), count);
  hookBefore(db, "update", db.update.bind(db), count);
  hookBefore(db, "delete", db.delete.bind(db), count);
  hookBefore(db, "batch", db.batch.bind(db), count);
  hookBefore(db, "run", db.run.bind(db), count);
  hookBefore(db, "all", db.all.bind(db), count);
  hookBefore(db, "get", db.get.bind(db), count);
  hookBefore(db, "values", db.values.bind(db), count);
  hookBefore(db, "transaction", db.transaction.bind(db), count);
  hookBefore(db, "$count", db.$count.bind(db), count);

  return db;
}

export function progressGuard(limit = CALLS_PER_READ): ProgressGuard {
  let calls = 0;
  let message: string | null = null;
  let released = false;
  let paused = 0;

  const count = (): void => {
    if (paused > 0) return;

    calls += 1;

    if (calls > limit && !released && message === null) {
      message =
        "no progress: the Instance opened " + String(limit) + " database calls for one read";

      throw new Error(message);
    }
  };

  return {
    database: (db) => counting(db, count),
    uncounted: async (work) => {
      paused += 1;

      try {
        return await work();
      } finally {
        paused -= 1;
      }
    },
    begin: () => {
      calls = 0;
      message = null;
    },
    release: () => {
      released = true;
    },
    tripped: () => message,
  };
}

type BatchStatements = Parameters<Database["batch"]>[0];

const WRITES_COMMENTS = 'into "thread_comments"';

const writesComments = (statements: BatchStatements): boolean =>
  statements.some(
    (statement) =>
      is(statement, SQLiteInsertBase) && statement.toSQL().sql.includes(WRITES_COMMENTS),
  );

export function beforePublication(db: Database, action: () => Promise<void>): Database {
  const batch = db.batch.bind(db);

  Object.defineProperty(db, "batch", {
    configurable: true,
    value: async (statements: BatchStatements) => {
      if (writesComments(statements)) await action();

      return batch(statements);
    },
  });

  return db;
}
