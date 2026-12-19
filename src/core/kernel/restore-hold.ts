import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { RestoreRefusal } from "../contract/restore-contract.ts";
import type { Database } from "./database.ts";
import {
  answeringRefusal,
  guards,
  holdsNoRow,
  insertGuard,
  refusedWith,
  unlessRefused,
} from "./guards.ts";
import { HOLDING_RESTORE_STATES } from "./restore-tables.ts";
import { listed } from "./schema-checks.ts";
import { restoreRuns } from "./schema.ts";
import { STALE } from "./vault-stale.ts";

export const NEWEST_RESTORE = sql`${restoreRuns.id} = (select max(${restoreRuns.id}) from ${restoreRuns})`;

export const RESUMABLE_RESTORE = sql`${restoreRuns.state} = 'paused'`;

export const UNWRITTEN_RESTORE = sql`${restoreRuns.state} in ('running', 'paused', 'failed', 'cancel-failed') and ${restoreRuns.wrote} = 0`;

export const UNDOABLE_RESTORE = sql`${restoreRuns.state} in ('running', 'paused', 'failed', 'cancel-failed') and ${restoreRuns.wrote} = 1`;

export const UNDOING_RESTORE = sql`${restoreRuns.state} = 'cancelling'`;

export const HOLDS_LIBRARY = sql`(${restoreRuns.state} in (${listed(HOLDING_RESTORE_STATES)}) or (${restoreRuns.state} = 'failed' and ${restoreRuns.wrote} = 1)) and ${NEWEST_RESTORE}`;

export function libraryHoldRead(db: Database) {
  return db
    .select({ one: sql<number>`1` })
    .from(restoreRuns)
    .where(HOLDS_LIBRARY)
    .limit(1);
}

export async function restoreHoldsLibrary(db: Database): Promise<boolean> {
  const [found] = await libraryHoldRead(db);

  return found !== undefined;
}

export function holdsNoRestore(db: Database) {
  return holdsNoRow(db, restoreRuns, HOLDS_LIBRARY);
}

export function restoreGuard(db: Database) {
  return insertGuard(db, holdsNoRestore(db), "restore");
}

export type Closed = { readonly kind: "restoring" };

const CLOSED: Closed = { kind: "restoring" };

export function heldBatch<Writes extends ReadonlyArray<BatchItem<"sqlite">>>(
  db: Database,
  writes: Writes,
  condition?: Readonly<SQLWrapper>,
) {
  return unlessRefused(async () => {
    if (condition === undefined) {
      const [, ...results] = await db.batch([
        restoreGuard(db),
        ...writes,
        db.delete(guards),
      ] as const);

      return results;
    }

    const [, , ...results] = await db.batch([
      restoreGuard(db),
      insertGuard(db, condition),
      ...writes,
      db.delete(guards),
    ] as const);

    return results;
  });
}

export function whileOpen<Result>(write: () => Promise<Result>): Promise<Result | Closed> {
  return answeringRefusal("restore", write, CLOSED);
}

export async function unlessHeld<Answer>(db: Database, answer: Answer): Promise<Answer | Closed> {
  return (await restoreHoldsLibrary(db)) ? CLOSED : answer;
}

export function isClosed<Result>(
  outcome: Result | Closed,
): outcome is Extract<Result | Closed, Closed> {
  return outcome === CLOSED;
}

export function heldOff(cause: unknown): boolean {
  return refusedWith(cause, "restore");
}

export type Ending =
  | {
      readonly state: "done" | "cancelled";
      readonly finishedAt: number;
      readonly updatedAt: number;
    }
  | { readonly state: "failed"; readonly failure: RestoreRefusal; readonly updatedAt: number };

export function mirrorAfter(db: Database, ending: Ending["state"]) {
  return ending === "failed" ? [] : STALE.library(db);
}
