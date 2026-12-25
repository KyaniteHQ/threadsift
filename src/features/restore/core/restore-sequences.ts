import { eq, notExists, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { RESTORE_SEQUENCE_WRITE_LIMIT } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { mappedJobId } from "../../../core/stored-files/item-file-objects.ts";
import type { Manifest } from "../../archive/core/export-format.ts";
import { EMBEDDED_JOB_ID } from "./named-files.ts";
import { tableSpec } from "./restore-registry.ts";

const sqliteSequence = sqliteTable("sqlite_sequence", {
  name: text("name"),
  seq: integer("seq"),
});

export function sequenceWrites(db: Database, manifest: Readonly<Manifest>) {
  return Object.entries(manifest.sequences).flatMap(([name, counter]) => {
    if (tableSpec(name)?.autoIncrement !== true) return [];

    const seq = Math.min(counter, RESTORE_SEQUENCE_WRITE_LIMIT);

    return [
      db
        .update(sqliteSequence)
        .set({ seq: sql`max(${sqliteSequence.seq}, ${seq})` })
        .where(eq(sqliteSequence.name, name)),
      db.insert(sqliteSequence).select(
        db
          .select({ name: sql<string>`${name}`.as("name"), seq: sql<number>`${seq}`.as("seq") })
          .from(sql`(select 1)`)
          .where(
            notExists(
              sql`(select 1 from ${sqliteSequence} where ${sqliteSequence.name} = ${name})`,
            ),
          ),
      ),
    ];
  });
}

export function jobKeyWrites(db: Database, restoreId: number) {
  const ceiling = sql`max(${EMBEDDED_JOB_ID}, ${mappedJobId(restoreId)})`;
  return [
    db
      .update(sqliteSequence)
      .set({ seq: sql`max(${sqliteSequence.seq}, ${ceiling})` })
      .where(eq(sqliteSequence.name, "jobs")),
    db.insert(sqliteSequence).select(
      db
        .select({
          name: sql<string>`'jobs'`.as("name"),
          seq: sql<number>`${ceiling}`.as("seq"),
        })
        .from(sql`(select 1)`)
        .where(
          sql`${ceiling} > 0 and not exists (select 1 from ${sqliteSequence} where ${sqliteSequence.name} = 'jobs')`,
        ),
    ),
  ];
}
