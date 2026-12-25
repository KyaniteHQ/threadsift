import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { insertGuard } from "../../../core/kernel/guards.ts";
import { beforeWrites, commit } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { items } from "../../../core/schema/schema.ts";
import { HOLDS_CONTENT } from "../../item/core/holds-content.ts";
import { atRevision } from "../../item/core/item-revision-read.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import { countedRun } from "./x-check-state.ts";
import type { Counted, Holding } from "./x-check-state.ts";

export type Withdrawn = "withdrawn" | "held";

export function unmoved(db: Database, itemId: number, revision: number) {
  return beforeWrites([insertGuard(db, atRevision(itemId, revision), "outcome")]);
}

export function awaitsWithdrawal(): SQL {
  return sql`(${items.xNote} is not 'x-post-absent' or ${HOLDS_CONTENT})`;
}

export async function committedUnlessHeld<Named extends Readonly<Record<string, Change>>>(
  db: Database,
  changes: Named,
  { fence, lease }: Readonly<Holding>,
  counted: Readonly<Counted>,
) {
  const results = await whileOpen(() =>
    commit(
      db,
      { counted: beforeWrites([countedRun(db, fence, counted)]), ...changes },
      holdsCheckLease(lease),
    ),
  );

  return results === null || isClosed(results) ? "held" : results;
}

export async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: (value: Value) => Promise<Withdrawn>,
): Promise<Withdrawn> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  return (await each(first)) === "held" ? "held" : inTurn(rest, each);
}
