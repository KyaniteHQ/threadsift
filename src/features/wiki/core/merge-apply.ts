import { eq, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, openedBy } from "../../../core/jobs/job-rows.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch } from "../../../core/library-hold/restore-hold.ts";
import { loggedMerge } from "../../../core/log/log-writes.ts";
import { mergeRuns } from "../../../core/schema/schema.ts";
import { retired } from "./catalog.ts";
import { MERGE } from "./merge-kinds.ts";
import type { MergeKindSpec, MergeRow } from "./merge-unit.ts";
import { mergePinWrites } from "./pins.ts";
import { atRevision, runEnded, unitAdvanced, unitApplied } from "./proposal-lifecycle.ts";

function unitGuard(id: number, row: Readonly<MergeRow>): SQL {
  const { table, subject, from, into } = MERGE[row.kind];
  const names = sql`${mergeRuns.proposalId} = ${id} and ${from} = ${row.from.id} and ${into} = ${row.into.id} and exists (select 1 from ${table} where ${table.id} = ${row.from.id} and ${table.key} = ${row.from.key}) and exists (select 1 from ${table} where ${table.id} = ${row.into.id} and ${table.key} = ${row.into.key})`;

  return sql`exists (select 1 from ${mergeRuns} join ${subject} on ${subject.proposalId} = ${mergeRuns.proposalId} where ${names} and ${atRevision(row.revision)})`;
}

function unlinked(db: Database, spec: Readonly<MergeKindSpec>, id: number): SQL {
  const absent = [spec.itemLink.entry, ...spec.alsoLinked].map((entry) =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(entry.table)
        .where(eq(entry, id)),
    ),
  );

  return sql.join(absent, sql` and `);
}

export async function applyUnit(
  ports: JobPorts,
  id: number,
  row: Readonly<MergeRow>,
): Promise<MergeRow | "ended" | null> {
  const { db } = ports;
  const spec = MERGE[row.kind];
  const { from, into } = row;
  const gone = unlinked(db, spec, from.id);
  const plan = await spec.plan({ db, from, into, cursor: row.cursor, gone });
  const revision = row.revision + 1;
  const ending = runEnded(db, id, gone);

  const writes = [
    unitApplied(db, id, plan.moving),
    ...mergePinWrites(db, row.kind, { from, into }),
    ...plan.moves,
    unitAdvanced(db, id, plan.cursor, revision),
    ...plan.before,
    ...loggedMerge(db, {
      action: spec.log,
      proposalId: id,
      mergedFrom: from.name,
      mergedInto: into.name,
      when: gone,
    }),
    ending,
    ...plan.wakes,
    ...retired(db, spec.table, from.id, gone),
  ];

  const written = await heldBatch(db, writes, unitGuard(id, row));

  if (written === null) return null;

  const resultOf = resultsOf(writes, written);

  await enqueueRows(ports, openedBy(plan.wakes, resultOf));

  return resultOf(ending).length > 0 ? "ended" : { ...row, cursor: plan.cursor, revision };
}
