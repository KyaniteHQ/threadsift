/* oxlint-disable quality/no-reflect-get, quality/no-reflect-apply, quality/no-unknown-returns, threadsift/no-runtime-typeof -- The hooks wrap the Instance's database in a proxy that counts the calls of each method that opens a statement, or runs an action before the first batch that writes the comments of a thread, whatever the arguments or statements hold. */
import type { Database } from "../src/core/kernel/database.ts";

const OPENING_CALLS = new Set([
  "select",
  "selectDistinct",
  "insert",
  "update",
  "delete",
  "batch",
  "run",
  "all",
  "get",
  "values",
  "transaction",
  "$count",
]);

export const CALLS_PER_READ = 5000;

export interface ProgressGuard {
  readonly database: (db: Database) => Database;
  readonly uncounted: <Value>(work: () => Promise<Value>) => Promise<Value>;
  readonly begin: () => void;
  readonly release: () => void;
  readonly tripped: () => string | null;
}

function counting(db: Database, count: () => void): Database {
  return new Proxy(db, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);

      if (typeof member !== "function" || !OPENING_CALLS.has(String(property))) return member;

      return (...args: ReadonlyArray<unknown>): unknown => {
        count();

        return Reflect.apply(member, target, args);
      };
    },
  });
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

interface Statement {
  readonly toSQL?: () => { readonly sql: string };
}

const WRITES_COMMENTS = 'into "thread_comments"';

const writesComments = (statements: ReadonlyArray<Statement>): boolean =>
  statements.some((statement) => statement.toSQL?.().sql.includes(WRITES_COMMENTS) === true);

export function beforePublication(db: Database, action: () => Promise<void>): Database {
  return new Proxy(db, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);

      if (property !== "batch" || typeof member !== "function") return member;

      return async (statements: ReadonlyArray<Statement>): Promise<unknown> => {
        if (writesComments(statements)) await action();

        return Reflect.apply(member, target, [statements]);
      };
    },
  });
}
