import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { columnsOf, plantedRow } from "./planted-row.ts";
import { settledRestore, uploadedRestore } from "./restore-fixtures.ts";
import { entriesOf, linesOf } from "./zip-fixtures.ts";

const EXPORT_ROOT = exportFilesPrefix(0).slice(0, -2);

const RowSchema = z.record(z.string(), z.unknown());

const LineSchema = z.union([z.array(z.unknown()), RowSchema]);

const RECORDS = /\/records\/(?<table>\w+)\.\d+\.jsonl$/u;

const NOT_A_ZIP = new TextEncoder().encode("this is not a zip");

describe("a Restore that starts on an Instance without Items", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const holds = (table: string, id: number) =>
    instance.database.rowCount(table, "rowid = ?", id) > 0;

  const removed = (table: string, id: number) => {
    using database = new DatabaseSync(instance.databaseFile);

    database.exec("pragma foreign_keys = off");
    database.prepare(`delete from ${table} where rowid = ?`).run(id);
  };

  const staysBeside = async (table: string) => {
    const restore = await uploadedRestore(instance, NOT_A_ZIP);
    const path = `/api/restore/${String(restore)}`;
    const id = plantedRow(instance, table);
    const { status } = await instance.send("POST", `${path}/start`);
    const stays = holds(table, id);

    if (status === 202) await settledRestore(instance, ["failed"]);

    await instance.send("DELETE", path);
    await settledRestore(instance, ["cancelled"]);
    removed(table, id);

    return status === 202 && stays;
  };

  it("finds each table that can hold a row empty, or empties it", async () => {
    const free = Object.entries(BACKUP_TABLES).flatMap(([table, listed]) =>
      "singleton" in listed ||
      columnsOf(instance, table).some(({ notnull, parent }) => notnull === 1 && parent !== null)
        ? []
        : [table],
    );
    const left: Array<string> = [];

    for (const table of free) {
      if (await staysBeside(table)) left.push(table);
    }

    assert.ok(free.length > 0);
    assert.deepEqual(left, []);
  });
});

it("holds a row that is written to any exported table while the Export runs", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  await savedLibrary(instance, { inlineText: 1, fileText: 0 });

  const { files } = instance.core;
  const put = files.put.bind(files);
  const written = new Map<string, number>();

  vi.spyOn(files, "put").mockImplementation(async (key: string, bytes: Uint8Array) => {
    if (written.size === 0 && key.startsWith(EXPORT_ROOT)) {
      for (const table of Object.keys(BACKUP_TABLES)) {
        written.set(table, plantedRow(instance, table));
      }
    }

    await put(key, bytes);
  });

  const entries = await entriesOf(await exportedZip(instance));
  const lines = Array.from(entries, ([name, bytes]) => ({
    table: RECORDS.exec(name)?.groups?.["table"],
    bytes,
  })).flatMap(({ table, bytes }) =>
    table === undefined
      ? []
      : linesOf(bytes).map((line) => ({ table, line: LineSchema.parse(JSON.parse(line)) })),
  );
  const missing = [...written].flatMap(([table, id]) => {
    const [row = {}] = instance.database.rows(
      RowSchema,
      `select * from ${table} where rowid = ?`,
      id,
    );
    const held = lines.some(
      ({ table: of, line }) =>
        of === table &&
        (Array.isArray(line)
          ? line.includes(id)
          : Object.entries(line).every(([column, cell]) => cell === row[column])),
    );

    return held ? [] : [table];
  });

  assert.ok(written.size > 0);
  assert.deepEqual(missing, []);
});
