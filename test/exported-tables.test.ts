import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import {
  BACKUP_TABLES,
  CARRIED_TABLES,
  backupTable,
} from "../src/features/backup/core/backup-tables.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { differencesIn, exportedRows, rowsNow } from "./exported-rows.ts";
import { Instance } from "./instance.ts";
import { columnsOf, plantedRow } from "./planted-row.ts";
import { settledRestore, uploadedRestore } from "./restore-fixtures.ts";
import { entriesOf } from "./zip-fixtures.ts";

const EXPORT_ROOT = exportFilesPrefix(0).slice(0, -2);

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

it("holds every row as it is at the end, also of each table that is written to while the Export runs", async (t) => {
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

      for (const { table, parent, column } of CARRIED_TABLES) {
        plantedRow(instance, parent, 1, { [column]: written.get(table) ?? 0 });
      }
    }

    await put(key, bytes);
  });

  const entries = await entriesOf(await exportedZip(instance));
  const tables = Object.keys(BACKUP_TABLES);
  const read = tables.map((table) => {
    const carrier = CARRIED_TABLES.find((carried) => carried.table === table);
    const { columns, leftOut } = backupTable(table);

    return {
      table,
      columns,
      leftOut,
      inZip: exportedRows(instance, entries, table),
      stored: rowsNow(
        instance,
        table,
        carrier && `id in (select ${carrier.column} from ${carrier.parent})`,
      ),
    };
  });

  assert.deepEqual([...written.keys()], tables);
  assert.deepEqual(
    {
      empty: read.flatMap(({ table, stored }) => (stored.size === 0 ? [table] : [])),
      withoutColumn: read.flatMap(({ table, columns, inZip }) =>
        columns.flatMap((column) =>
          [...inZip.values()].every((line) => column in line) ? [] : [`${table}.${column}`],
        ),
      ),
      differences: read.flatMap(({ table, ...rows }) => differencesIn(table, rows)),
    },
    { empty: [], withoutColumn: [], differences: [] },
  );
});
