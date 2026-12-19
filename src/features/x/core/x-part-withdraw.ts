import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { answeringRefusal, insertGuard } from "../../../core/kernel/guards.ts";
import { restartedItemRead } from "../../../core/kernel/job-close.ts";
import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { itemRevisions, items } from "../../../core/kernel/schema.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { batchedUnlessHeld } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

export function storedState(db: Database, itemId: number) {
  return db
    .select({
      postText: items.postText,
      generation: items.generation,
      revision: itemRevisions.revision,
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, itemId));
}

function unmoved(db: Database, itemId: number, revision: number) {
  return insertGuard(
    db,
    sql`exists (select 1 from ${itemRevisions} where ${itemRevisions.itemId} = ${itemId} and ${itemRevisions.revision} = ${revision})`,
    "outcome",
  );
}

export async function onceUnmoved<Result extends string>(
  attempt: () => Promise<Result>,
): Promise<Result> {
  const result = await answeringRefusal("outcome", attempt, null);

  return result ?? onceUnmoved(attempt);
}

interface Opening {
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly opened: (results: ReadonlyArray<unknown>) => ReadonlyArray<Readonly<{ id: number }>>;
}

interface Part {
  readonly revision: number;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly redigest: Readonly<Opening> | null;
  readonly counted: Counted;
}

export async function partWithdrawn(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  itemId: number,
  { revision, writes, redigest, counted }: Readonly<Part>,
  { now, holding }: Readonly<{ now: number; holding: Readonly<Holding> }>,
): Promise<Withdrawn> {
  const { db } = ports;
  const read = restartedItemRead(db, itemId, now);
  const head = [unmoved(db, itemId, revision), ...writes];
  const written = await batchedUnlessHeld(
    db,
    [...head, ...read.writes, ...(redigest?.writes ?? [])],
    holding,
    counted,
  );

  if (written === "held") return "held";

  const after = written.slice(head.length);

  await enqueueRows(ports, [
    ...read.opened(after),
    ...(redigest?.opened(after.slice(read.writes.length)) ?? []),
  ]);

  return "withdrawn";
}
