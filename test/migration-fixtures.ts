import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { openDatabase } from "../src/targets/node/database.ts";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

const Cells = z.record(z.string(), z.unknown());

type Table = (query: string) => ReadonlyArray<ReadonlyArray<unknown>>;

export function olderLibrary(folder: string, next: string, script: string): string {
  const earlier = join(folder, "earlier");
  const file = join(folder, "threadsift.db");

  mkdirSync(earlier);
  for (const name of readdirSync(MIGRATIONS)) {
    if (name.endsWith(".sql") && name < next) {
      copyFileSync(join(MIGRATIONS, name), join(earlier, name));
    }
  }
  openDatabase(file, earlier).close();

  using database = new DatabaseSync(file);

  database.exec(script);

  return file;
}

export function reading<Read>(file: string, read: (table: Table) => Read): Read {
  using database = new DatabaseSync(file, { readOnly: true });

  return read((query) =>
    database
      .prepare(query)
      .all()
      .map((row) => Object.values(Cells.parse(row))),
  );
}

export const everything = (file: string) =>
  reading(file, (table) => {
    const names = table("select name from sqlite_master where type = 'table' order by name");

    return names.map(([name]) => [name, table(`select * from "${String(name)}"`)]);
  });

export function converted(file: string): void {
  openDatabase(file, MIGRATIONS).close();
}

const UNFINISHED_RESTORE =
  "insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (1, 'uploading', '{}', 1, 1, 1, 1);";

export const FAILED_RESTORE = `
  ${UNFINISHED_RESTORE}
  update restores set state = 'running', phase = 'check';
  update restores set wrote = 1;
  update restores set state = 'failed', failure = 'unreadable';`;

export const OPEN_RESTORES = [
  { why: "a Restore is unfinished", script: UNFINISHED_RESTORE, error: /guards_restore/u },
  {
    why: "the newest Restore failed after it wrote rows",
    script: FAILED_RESTORE,
    error: /guards_restore/u,
  },
];

export function assertRefusedWhole(next: string, script: string, error: RegExp): void {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-migration-"));
  const file = olderLibrary(folder.path, next, script);
  const before = everything(file);

  assert.throws(() => {
    converted(file);
  }, error);
  assert.deepEqual(everything(file), before);
}
