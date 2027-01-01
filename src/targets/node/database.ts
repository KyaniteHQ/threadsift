import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { StatementSync } from "node:sqlite";
import { setImmediate } from "node:timers";

import type { AsyncBatchRemoteCallback, RemoteCallback } from "drizzle-orm/sqlite-proxy";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { z } from "zod";

import type { Database } from "../../core/kernel/database.ts";
import { reportFailure } from "../../core/kernel/failure-log.ts";

const SqlParamsSchema = z.array(
  z.union([z.null(), z.number(), z.bigint(), z.string(), z.instanceof(Uint8Array)]),
);

export interface OpenDatabase {
  readonly db: Database;
  readonly jobsDb: Database;
  close(): void;
}

const ROLLBACK_FAILED = { event: "transaction-rollback-failed", fields: {} } as const;

function rollBack(sqlite: DatabaseSync): void {
  try {
    if (sqlite.isTransaction) sqlite.exec("ROLLBACK");
  } catch (cause) {
    reportFailure(ROLLBACK_FAILED, cause);
  }
}

function inTransaction<T>(sqlite: DatabaseSync, work: () => T): T {
  sqlite.exec("BEGIN");

  try {
    const result = work();
    sqlite.exec("COMMIT");

    return result;
  } catch (error) {
    rollBack(sqlite);

    throw error;
  }
}

function applyMigrations(sqlite: DatabaseSync, migrationsDir: string): void {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS d1_migrations(
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`);

  const applied = new Set(
    sqlite
      .prepare("SELECT name FROM d1_migrations")
      .all()
      .map((row) => row["name"]),
  );

  const pending = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql") && !applied.has(name))
    .toSorted();

  for (const name of pending) {
    inTransaction(sqlite, () => {
      sqlite.exec(readFileSync(join(migrationsDir, name), "utf8"));
      sqlite.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
    });
  }
}

interface RemoteQuery {
  readonly sql: string;
  readonly params: ReadonlyArray<unknown>;
  readonly method: "run" | "all" | "values" | "get";
}

function unkeyableColumns(statement: StatementSync): string | null {
  const names = statement.columns().map(({ name }) => name);
  const keys = Object.keys(Object.fromEntries(names.map((name) => [name, null])));

  return keys.length === names.length && keys.every((key, at) => key === names[at])
    ? null
    : names.join(", ");
}

interface Prepared {
  readonly statement: StatementSync;
  readonly unkeyable: string | null;
}

const STATEMENTS_KEPT = 500;

const BOUND_KEPT = 64 * 1024;

function boundSize(params: ReadonlyArray<z.infer<typeof SqlParamsSchema>[number]>): number {
  return params.reduce<number>(
    (sum, param) =>
      typeof param === "string" || param instanceof Uint8Array ? sum + param.length : sum,
    0,
  );
}

class Connection {
  private readonly sqlite: DatabaseSync;
  private readonly kept = new Map<string, Prepared>();

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  query(query: Readonly<RemoteQuery>) {
    return this.execute(this.prepared(query.sql), query);
  }

  batch(queries: ReadonlyArray<RemoteQuery>) {
    return inTransaction(this.sqlite, () =>
      queries.map((query) => {
        const prepared = this.prepared(query.sql);

        if (prepared.unkeyable !== null) {
          throw new Error(
            `A D1 batch returns each row as an object, which cannot keep the columns ${prepared.unkeyable}`,
          );
        }

        return this.execute(prepared, query);
      }),
    );
  }

  private prepared(sql: string): Prepared {
    const known = this.kept.get(sql);

    if (known !== undefined) {
      this.kept.delete(sql);
      this.kept.set(sql, known);

      return known;
    }

    const statement = this.sqlite.prepare(sql);
    const prepared = { statement, unkeyable: unkeyableColumns(statement) };
    statement.setReturnArrays(true);

    const [oldest] = this.kept.keys();
    if (this.kept.size >= STATEMENTS_KEPT && oldest !== undefined) this.kept.delete(oldest);
    this.kept.set(sql, prepared);

    return prepared;
  }

  private execute({ statement }: Prepared, { sql, params, method }: Readonly<RemoteQuery>) {
    const bound = SqlParamsSchema.parse(params);

    if (boundSize(bound) > BOUND_KEPT) this.kept.delete(sql);

    if (method === "run") {
      statement.run(...bound);

      return { rows: [] };
    }

    if (method === "get") {
      throw new Error("The sqlite-proxy get method is not supported; use all");
    }

    return { rows: statement.all(...bound) };
  }
}

const TURN_MS = 10;

type Take = <T>(work: () => T) => Promise<T>;

const atOnce: Take = (work) =>
  new Promise((resolve) => {
    resolve(work());
  });

function sharingTheThread(): Take {
  let startedAt: number | null = null;

  return async (work) => {
    if (startedAt !== null && performance.now() - startedAt > TURN_MS) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }

    if (startedAt === null) {
      startedAt = performance.now();
      setImmediate(() => {
        startedAt = null;
      });
    }

    return work();
  };
}

function proxyTo(connection: Connection, take: Take): RemoteCallback {
  return (sql, params, method) => take(() => connection.query({ sql, params, method }));
}

function batchTo(connection: Connection, take: Take): AsyncBatchRemoteCallback {
  return (queries) => take(() => connection.batch(queries));
}

const BUSY_TIMEOUT_MS = 5000;

const CONNECTION_SETTINGS = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA journal_size_limit = ${64 * 1024 * 1024};
  PRAGMA cache_size = -${64 * 1024};
`;

function openedFile(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });

  try {
    return new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS });
  } catch (error) {
    throw new Error(
      `The database ${file} cannot be opened. DATA_DIR must be a folder in which this process may read and write`,
      { cause: error },
    );
  }
}

export function openDatabase(file: string, migrationsDir: string): OpenDatabase {
  const sqlite = openedFile(file);
  sqlite.exec(CONNECTION_SETTINGS);
  applyMigrations(sqlite, migrationsDir);
  const connection = new Connection(sqlite);
  const databaseOf = (take: Take) => drizzle(proxyTo(connection, take), batchTo(connection, take));

  return {
    db: databaseOf(atOnce),
    jobsDb: databaseOf(sharingTheThread()),
    close: () => {
      sqlite.close();
    },
  };
}
