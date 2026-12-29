import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { BACKUP_TABLES, backupTable } from "../src/features/backup/core/backup-tables.ts";
import { exportChanging, readyEntries } from "./export-change-run.ts";
import { savedLibrary } from "./export-restore-fixtures.ts";
import { differencesIn, exportedRows, rowsNow } from "./exported-rows.ts";
import { Instance } from "./instance.ts";
import { columnsOf, plantedRow } from "./planted-row.ts";
import { container } from "./reading-fixtures.ts";
import { settledRestore, uploadedRestore } from "./restore-fixtures.ts";

const RefusalSchema = z.object({ code: z.string() });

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

  const uploaded = async () => `/api/restore/${String(await uploadedRestore(instance, NOT_A_ZIP))}`;

  const cancelled = async (path: string) => {
    await instance.send("DELETE", path);
    await settledRestore(instance, ["cancelled"]);
  };

  const refusedAndKept = async (table: string) => {
    const path = await uploaded();
    const id = plantedRow(instance, table);
    const { status, body } = await instance.send("POST", `${path}/start`);
    const refused =
      status === 409 && RefusalSchema.parse(JSON.parse(body)).code === "library-not-empty";
    const kept = holds(table, id);

    if (status === 202) await settledRestore(instance, ["failed"]);

    await cancelled(path);
    removed(table, id);

    return refused && kept;
  };

  it("is accepted while every table is empty, and refused beside a row of any table that can hold one, which stays", async () => {
    const path = await uploaded();
    const control = await instance.send("POST", `${path}/start`);

    assert.equal(control.status, 202, control.body);
    await settledRestore(instance, ["failed"]);
    await cancelled(path);

    const free = Object.entries(BACKUP_TABLES).flatMap(([table, listed]) =>
      "singleton" in listed ||
      columnsOf(instance, table).some(({ notnull, parent }) => notnull === 1 && parent !== null)
        ? []
        : [table],
    );
    const missed: Array<string> = [];

    for (const table of free) {
      if (!(await refusedAndKept(table))) missed.push(table);
    }

    assert.ok(free.length > 0);
    assert.deepEqual(missed, []);
  });
});

it("holds every row as it is at the end, also of each table that is written to while the Export runs", async (t) => {
  const { instance } = await container(t);
  await savedLibrary(instance, { inlineText: 1, fileText: 0 });

  const tables = Object.keys(BACKUP_TABLES);
  const written = new Map<string, number>();
  const exported = await exportChanging(instance, () => {
    for (const table of tables) written.set(table, plantedRow(instance, table));
  });
  const entries = await readyEntries(instance, exported);
  const read = tables.map((table) => {
    const { columns, leftOut } = backupTable(table);

    return {
      table,
      columns,
      leftOut,
      inZip: exportedRows(instance, entries, table),
      stored: rowsNow(instance, table),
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
