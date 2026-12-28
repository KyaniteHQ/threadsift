import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import type { Instance } from "./instance.ts";

const PLANTED_ID = 900_000;

const ColumnSchema = z.object({
  name: z.string(),
  type: z.string(),
  notnull: z.number(),
  pk: z.number(),
  parent: z.string().nullable(),
});

const RowIdSchema = z.object({ id: z.number() });

export const columnsOf = ({ database }: Instance, table: string) =>
  database.rows(
    ColumnSchema,
    'select held.name, held.type, held."notnull", held.pk, (select "table" from pragma_foreign_key_list(?1) where "from" = held.name limit 1) as parent from pragma_table_info(?1) as held',
    table,
  );

type Cells = Readonly<Record<string, string | number>>;

export function plantedRow(
  instance: Instance,
  table: string,
  itemId = 1,
  named: Cells = {},
): number {
  const cells = new Map<string, string | number>(
    columnsOf(instance, table).flatMap(
      ({ name, type, notnull, pk, parent }): Array<[string, string | number]> => {
        const given = named[name];

        if (given !== undefined) return [[name, given]];
        if (notnull === 0 && pk !== 1) return [];
        if (name === "source") return [[name, "x"]];
        if (type.toLowerCase() !== "integer") return [[name, "[]"]];
        if (parent === "items") return [[name, itemId]];

        return [[name, pk === 1 ? PLANTED_ID : 1]];
      },
    ),
  );

  using database = new DatabaseSync(instance.databaseFile);

  database.exec(
    "pragma foreign_keys = off; pragma ignore_check_constraints = on; pragma recursive_triggers = on",
  );

  return RowIdSchema.parse(
    database
      .prepare(
        `insert or replace into ${table} (${[...cells.keys()].join(", ")}) values (${[...cells].map(() => "?").join(", ")}) returning rowid as id`,
      )
      .get(...cells.values()),
  ).id;
}
