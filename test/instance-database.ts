import {
  copyFileSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import type { DatabaseSyncOptions } from "node:sqlite";

import { z } from "zod";

import { errnoCodeOf } from "../src/core/kernel/failure-log.ts";
import { openDatabase } from "../src/targets/node/database.ts";
import { watchedStatements } from "./database-connection.ts";
import { until } from "./library-fixtures.ts";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

const D1_LIMITS = {
  length: 2_000_000,
  sqlLength: 100_000,
  column: 100,
  compoundSelect: 5,
  functionArg: 127,
  likePatternLength: 50,
  variableNumber: 100,
  triggerDepth: 10,
} as const satisfies DatabaseSyncOptions["limits"];

export function openMigrated(file: string) {
  const connections = new Set<DatabaseSync>();
  using _ = watchedStatements(({ database }) => {
    connections.add(database);
  });
  const opened = openDatabase(file, MIGRATIONS);

  const [connection] = connections;

  if (connection === undefined) throw new Error("The database ran no statement when it opened");

  Object.assign(connection.limits, D1_LIMITS);

  return opened;
}

export function instanceDatabase(template?: Readonly<Uint8Array>) {
  using cleanup = new DisposableStack();
  const folder = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "threadsift-test-"))).path;
  const file = join(folder, "threadsift.db");

  if (template !== undefined) writeFileSync(file, template);

  const database = openMigrated(file);
  cleanup.defer(() => {
    database.close();
  });
  const resources = cleanup.move();

  return {
    db: database.db,
    jobsDb: database.jobsDb,
    file,
    dataDir: join(folder, "data"),
    [Symbol.dispose]: () => {
      resources.dispose();
    },
  };
}

export function upgradedDatabase(from: string, seed: string, ...params: ReadonlyArray<Param>) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-test-"));
  const earlier = join(folder.path, "migrations");
  const file = join(folder.path, "threadsift.db");

  mkdirSync(earlier);

  for (const name of readdirSync(MIGRATIONS)) {
    if (name.endsWith(".sql") && name < from) {
      copyFileSync(join(MIGRATIONS, name), join(earlier, name));
    }
  }

  openDatabase(file, earlier).close();
  databaseOf(file).exec(seed, ...params);

  return instanceDatabase(readFileSync(file));
}

export async function snapshotDatabase(file: string): Promise<Uint8Array> {
  const snapshot = join(dirname(file), "owner.db");
  using source = new DatabaseSync(file, { readOnly: true });
  await backup(source, snapshot);

  return readFileSync(snapshot);
}

type Param = string | number | null;

const CountSchema = z.object({ n: z.number() });

const MigrationSchema = z.object({ name: z.string() });

const IdentitySchema = z.object({ value: z.string() });

export function databaseOf(file: string) {
  const exec = (query: string, ...params: ReadonlyArray<Param>): void => {
    using database = new DatabaseSync(file);

    database.prepare(query).run(...params);
  };

  const script = (statements: string): void => {
    using database = new DatabaseSync(file);

    database.exec(statements);
  };

  const rows = <Schema extends z.ZodType>(
    schema: Schema,
    query: string,
    ...params: ReadonlyArray<Param>
  ): Array<z.infer<Schema>> => {
    using database = new DatabaseSync(file, { readOnly: true });

    return database
      .prepare(query)
      .all(...params)
      .map((row) => schema.parse(row));
  };

  const count = (query: string, ...params: ReadonlyArray<Param>): number => {
    const [row] = rows(CountSchema, query, ...params);
    if (row === undefined) throw new Error("The count query returned no row");

    return row.n;
  };

  return {
    exec,
    script,
    rows,
    count,
    rowCount: (table: string, where = "1 = 1", ...params: ReadonlyArray<Param>): number =>
      count(`select count(*) as n from ${table} where ${where}`, ...params),
    catalogVersion: (): number => count("select version as n from catalog_version where id = 1"),
    latestMigration: (): string | undefined =>
      rows(MigrationSchema, "select max(name) as name from d1_migrations")[0]?.name,
    libraryName: (): string =>
      rows(IdentitySchema, "select value from database_identity where id = 1")[0]?.value ?? "",
  };
}

export const storedBytes = (file: string): Buffer =>
  Buffer.concat([file, `${file}-wal`].map((name) => readFileSync(name)));

export function snapshotBefore(migration: string, seed: string): Uint8Array {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-test-"));
  const earlier = join(folder.path, "migrations");
  const file = join(folder.path, "threadsift.db");

  mkdirSync(earlier);

  for (const name of readdirSync(MIGRATIONS)) {
    if (name.endsWith(".sql") && name < migration) {
      copyFileSync(join(MIGRATIONS, name), join(earlier, name));
    }
  }

  openDatabase(file, earlier).close();
  databaseOf(file).script(seed);

  return readFileSync(file);
}

function openFileOf(descriptor: string): ReadonlyArray<string> {
  try {
    return [readlinkSync(join("/proc/self/fd", descriptor))];
  } catch (error) {
    if (errnoCodeOf(error) === "ENOENT") return [];

    throw error;
  }
}

export async function untilStoredFilesClosed(databaseFile: string): Promise<void> {
  const stored = `${join(realpathSync(dirname(databaseFile)), "data", "files")}${sep}`;

  await until(
    "every stored file is closed",
    () =>
      readdirSync("/proc/self/fd")
        .flatMap((descriptor) => openFileOf(descriptor))
        .filter((file) => file.startsWith(stored)),
    (open) => open.length === 0,
  );
}
