import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { Instance } from "./instance.ts";
import { columnsOf, plantedRow } from "./planted-row.ts";
import { settledRestore, uploadedRestore } from "./restore-fixtures.ts";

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
