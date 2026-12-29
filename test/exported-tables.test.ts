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

  const foundOrEmptied = async (table: string) => {
    const restore = await uploadedRestore(instance, NOT_A_ZIP);
    const path = `/api/restore/${String(restore)}`;
    const id = plantedRow(instance, table);
    const answer = await instance.send("POST", `${path}/start`);
    const started = answer.status === 202;
    const found = started
      ? !holds(table, id)
      : RefusalSchema.parse(JSON.parse(answer.body)).code === "library-not-empty";

    if (started) await settledRestore(instance, ["failed"]);

    await instance.send("DELETE", path);
    await settledRestore(instance, ["cancelled"]);
    removed(table, id);

    return found;
  };

  it("finds each table that can hold a row empty, or empties it", async () => {
    const free = Object.entries(BACKUP_TABLES).flatMap(([table, listed]) =>
      "singleton" in listed ||
      columnsOf(instance, table).some(({ notnull, parent }) => notnull === 1 && parent !== null)
        ? []
        : [table],
    );
    const missed: Array<string> = [];

    for (const table of free) {
      if (!(await foundOrEmptied(table))) missed.push(table);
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
