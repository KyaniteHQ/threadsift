import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { insertGuard } from "../../../core/kernel/guards.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { itemRevisions, items } from "../../../core/kernel/schema.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import { countedRun } from "./x-check-state.ts";
import type { Counted, Holding } from "./x-check-state.ts";

export type Withdrawn = "withdrawn" | "held";

export function unmoved(db: Database, itemId: number, revision: number) {
  return insertGuard(
    db,
    sql`exists (select 1 from ${itemRevisions} where ${itemRevisions.itemId} = ${itemId} and ${itemRevisions.revision} = ${revision})`,
    "outcome",
  );
}

export function awaitsWithdrawal(): SQL {
  return sql`(${items.xNote} is not 'x-post-absent' or ${HOLDS_CONTENT})`;
}

export async function batchedUnlessHeld<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  { fence, lease }: Readonly<Holding>,
  counted: Readonly<Counted>,
) {
  const results = await whileOpen(() =>
    heldBatch(db, [countedRun(db, fence, counted), ...writes] as const, holdsCheckLease(lease)),
  );

  if (results === null || isClosed(results)) return "held";

  const [, ...written] = results;

  return written;
}

export async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: (value: Value) => Promise<Withdrawn>,
): Promise<Withdrawn> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  return (await each(first)) === "held" ? "held" : inTurn(rest, each);
}
