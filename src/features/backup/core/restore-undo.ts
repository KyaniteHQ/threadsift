import { sql } from "drizzle-orm";

import { RESTORE_UNDO_ROWS, UndoCursorSchema } from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { logStartedNow } from "../../../core/log/log-writes.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { removeObjectsOfRun } from "../../../core/stored-files/file-removal.ts";
import { RESTORE_ORDER, tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";
import { endedUnit, steppedUnit } from "./restore-unit.ts";
import type { UnitFence } from "./restore-unit.ts";

type Undone = Readonly<Pick<TableSpec, "table">>;

const DEPENDENTS: ReadonlyArray<Undone> = RESTORE_ORDER.flatMap((name) =>
  (tableSpec(name)?.rebuiltInto ?? []).map((table) => ({ table })),
);

const UNDO_TABLES: ReadonlyArray<Undone> = [
  ...DEPENDENTS,
  ...RESTORE_ORDER.toReversed().flatMap((name) => {
    const spec = tableSpec(name);

    return spec === undefined || spec.singleton !== null ? [] : [spec];
  }),
];

function cancelledUnit(db: Database, run: Readonly<RestoreRow>): JobOutcome {
  return endedUnit(db, run, { move: "undone" }, run.wrote ? [logStartedNow(db)] : []);
}

async function nextTable(db: Database): Promise<Undone | null> {
  const [first, ...rest] = UNDO_TABLES.map((spec) =>
    db
      .select({ one: sql<number>`1` })
      .from(spec.table)
      .limit(1),
  );

  if (first === undefined) return null;

  const found = await db.batch([first, ...rest]);

  return UNDO_TABLES.find((_, at) => (found[at] ?? []).length > 0) ?? null;
}

export async function undoUnit(
  { db, files }: Pick<JobPorts, "db" | "files">,
  run: Readonly<RestoreRow>,
  fence: UnitFence,
): Promise<JobOutcome> {
  if (!run.wrote) return cancelledUnit(db, run);

  const units = UndoCursorSchema.parse(JSON.parse(run.cursor)).units + 1;
  const stepped = steppedUnit(db, run, { cursor: JSON.stringify({ units }) });
  const table = await nextTable(db);

  if (table !== null) {
    return {
      ...stepped,
      writes: [
        db
          .delete(table.table)
          .where(sql`rowid in (select rowid from ${table.table} limit ${RESTORE_UNDO_ROWS})`),
        ...stepped.writes,
      ],
    };
  }

  const retired = await removeObjectsOfRun({ db, files }, run.id, () =>
    fence("a restored file delete"),
  );

  return retired.length === 0
    ? cancelledUnit(db, run)
    : { ...stepped, writes: [...retired, ...stepped.writes] };
}
