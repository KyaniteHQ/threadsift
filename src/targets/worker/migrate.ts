import { z } from "zod";

import { logFailure, readOrAssume } from "../../core/kernel/failure-log.ts";
import { newestMigrationOf } from "../shared/newest-migration.ts";

interface Statement {
  readonly bind: (...values: ReadonlyArray<string>) => Statement;
}

export interface MigratedDatabase {
  readonly prepare: (query: string) => Statement;
  readonly batch: (
    statements: Array<Statement>,
  ) => Promise<ReadonlyArray<{ readonly results: unknown }>>;
}

const FOLDER = "../../../migrations/";

const MIGRATIONS = Object.entries(
  import.meta.glob<string>("../../../migrations/*.sql", { query: "?raw", import: "default" }),
).map(([path, read]) => ({ name: path.slice(FOLDER.length), read }));

export const NEWEST_MIGRATION = newestMigrationOf(MIGRATIONS.map(({ name }) => name));

const LEDGER = `CREATE TABLE IF NOT EXISTS d1_migrations(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
)`;

const AppliedSchema = z.array(z.object({ name: z.string() }));

const LEDGER_UNREADABLE = { event: "migration-ledger-unreadable", fields: {} } as const;

const UP_TO_DATE = new WeakSet<MigratedDatabase>();

async function appliedIn(database: MigratedDatabase): Promise<ReadonlySet<string>> {
  const answers = await database.batch([
    database.prepare(LEDGER),
    database.prepare("SELECT name FROM d1_migrations"),
  ]);

  return new Set(AppliedSchema.parse(answers[1]?.results).map(({ name }) => name));
}

async function apply(database: MigratedDatabase, name: string, script: string): Promise<void> {
  try {
    await database.batch([
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(name),
      ...script.split("--> statement-breakpoint").map((statement) => database.prepare(statement)),
    ]);
  } catch (error) {
    const appliedByAnotherIsolate = await readOrAssume(false, LEDGER_UNREADABLE, async () =>
      (await appliedIn(database)).has(name),
    );

    if (!appliedByAnotherIsolate) throw error;

    logFailure("migration-applied-by-another-isolate", {}, error);
  }
}

export async function migrate(database: MigratedDatabase): Promise<void> {
  if (UP_TO_DATE.has(database)) return;

  const applied = await appliedIn(database);

  for (const { name, read } of MIGRATIONS.filter((migration) => !applied.has(migration.name))) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each migration builds on the one before it.
    await apply(database, name, await read());
  }

  UP_TO_DATE.add(database);
}
