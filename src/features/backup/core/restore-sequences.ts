import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { RESTORE_SEQUENCE_WRITE_LIMIT } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { mappedJobId } from "../../../core/stored-files/item-file-objects.ts";
import type { Manifest } from "./export-format.ts";
import { EMBEDDED_JOB_ID } from "./named-files.ts";
import { tableSpec } from "./restore-registry.ts";

const sqliteSequence = sqliteTable("sqlite_sequence", {
  name: text("name"),
  seq: integer("seq"),
});

function raised(db: Database, name: string, value: Readonly<SQL>, when?: Readonly<SQL>) {
  return [
    db
      .update(sqliteSequence)
      .set({ seq: sql`max(${sqliteSequence.seq}, ${value})` })
      .where(eq(sqliteSequence.name, name)),
    db.insert(sqliteSequence).select(
      db
        .select({ name: sql<string>`${name}`.as("name"), seq: sql<number>`${value}`.as("seq") })
        .from(sql`(select 1)`)
        .where(
          and(
            when,
            notExists(
              sql`(select 1 from ${sqliteSequence} where ${sqliteSequence.name} = ${name})`,
            ),
          ),
        ),
    ),
  ];
}

export function sequenceWrites(db: Database, manifest: Readonly<Manifest>) {
  return Object.entries(manifest.sequences).flatMap(([name, counter]) =>
    tableSpec(name)?.autoIncrement === true
      ? raised(db, name, sql`${Math.min(counter, RESTORE_SEQUENCE_WRITE_LIMIT)}`)
      : [],
  );
}

export function jobKeyWrites(db: Database, restoreId: number) {
  const ceiling = sql`max(${EMBEDDED_JOB_ID}, ${mappedJobId(restoreId)})`;

  return raised(db, "jobs", ceiling, sql`${ceiling} > 0`);
}
