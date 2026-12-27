import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { Instance } from "./instance.ts";
import { settledRestore, uploadedRestore } from "./restore-fixtures.ts";

const NOT_A_ZIP = new TextEncoder().encode("this is not a zip");

const PLANTED_ID = 900_000;

const ColumnSchema = z.object({
  name: z.string(),
  type: z.string(),
  notnull: z.number(),
  pk: z.number(),
  parent: z.string().nullable(),
});

const RowIdSchema = z.object({ id: z.number() });

describe("a Restore that starts on an Instance without Items", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const columnsOf = (table: string) =>
    instance.database.rows(
      ColumnSchema,
      'select held.name, held.type, held."notnull", held.pk, (select "table" from pragma_foreign_key_list(?1) where "from" = held.name limit 1) as parent from pragma_table_info(?1) as held',
      table,
    );

  const holds = (table: string, id: number) =>
    instance.database.rowCount(table, "rowid = ?", id) > 0;

  const planted = (table: string) => {
    const cells = new Map<string, string | number>(
      columnsOf(table).flatMap(({ name, type, notnull, pk }): Array<[string, string | number]> => {
        if (type.toLowerCase() !== "integer") return notnull === 1 ? [[name, "[]"]] : [];

        return notnull === 1 || pk === 1 ? [[name, pk === 1 ? PLANTED_ID : 1]] : [];
      }),
    );

    using database = new DatabaseSync(instance.databaseFile);

    database.exec("pragma foreign_keys = off; pragma ignore_check_constraints = on");

    return RowIdSchema.parse(
      database
        .prepare(
          `insert into ${table} (${[...cells.keys()].join(", ")}) values (${[...cells].map(() => "?").join(", ")}) returning rowid as id`,
        )
        .get(...cells.values()),
    ).id;
  };

  const removed = (table: string, id: number) => {
    using database = new DatabaseSync(instance.databaseFile);

    database.exec("pragma foreign_keys = off");
    database.prepare(`delete from ${table} where rowid = ?`).run(id);
  };

  const staysBeside = async (table: string) => {
    const restore = await uploadedRestore(instance, NOT_A_ZIP);
    const path = `/api/restore/${String(restore)}`;
    const id = planted(table);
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
      columnsOf(table).some(({ notnull, parent }) => notnull === 1 && parent !== null)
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
