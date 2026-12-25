import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { ResultOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { answeringRefusal } from "../../../core/kernel/guards.ts";
import { restartedItemRead } from "../../../core/kernel/job-close.ts";
import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryHoldRead } from "../../../core/kernel/restore-hold.ts";
import { itemRevisions, items } from "../../../core/kernel/schema.ts";
import { sameLibraryOpen } from "./x-check-lease.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { batchedUnlessHeld, unmoved } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

export function storedState(db: Database, itemId: number) {
  const state = db
    .select({
      normalizedUrl: items.normalizedUrl,
      originalUrl: items.originalUrl,
      postText: items.postText,
      generation: items.generation,
      revision: itemRevisions.revision,
    })
    .from(items)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
    .where(eq(items.id, itemId));

  return [libraryHoldRead(db), state] as const;
}

export type TimedHolding = Holding & { readonly deadline: number };

export async function onceUnmoved(
  db: Database,
  holding: Readonly<TimedHolding>,
  attempt: () => Promise<Withdrawn>,
): Promise<Withdrawn> {
  const result = await answeringRefusal("outcome", attempt, null);

  if (result !== null) return result;
  if (Date.now() > holding.deadline) return "held";

  const open = await sameLibraryOpen(db, holding.lease);

  if (!open || Date.now() > holding.deadline) return "held";

  return answeringRefusal("outcome", attempt, "held" as const);
}

interface Opening {
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly opened: (resultOf: ResultOf) => ReadonlyArray<Readonly<{ id: number }>>;
}

interface Part {
  readonly address: string;
  readonly revision: number;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly redigest: Readonly<Opening> | null;
  readonly counted: Counted;
}

export async function partWithdrawn(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  itemId: number,
  { address, revision, writes, redigest, counted }: Readonly<Part>,
  { now, holding }: Readonly<{ now: number; holding: Readonly<Holding> }>,
): Promise<Withdrawn> {
  const { db } = ports;
  const read = restartedItemRead(db, itemId, { address, now });
  const batch = [
    unmoved(db, itemId, revision),
    ...writes,
    ...read.writes,
    ...(redigest?.writes ?? []),
  ];
  const written = await batchedUnlessHeld(db, batch, holding, counted);

  if (written === "held") return "held";

  const resultOf = resultsOf(batch, written);

  await enqueueRows(ports, [...read.opened(resultOf), ...(redigest?.opened(resultOf) ?? [])]);

  return "withdrawn";
}
