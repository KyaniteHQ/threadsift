import { eq } from "drizzle-orm";

import { restartedItemRead } from "../../../core/jobs/job-close.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { answeringRefusal } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { sequence, together, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { libraryHoldRead } from "../../../core/library-hold/restore-hold.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { sameLibraryOpen } from "./x-check-lease.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { committedUnlessHeld, unmoved } from "./x-reply-withdraw.ts";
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

interface Part {
  readonly address: string;
  readonly revision: number;
  readonly dropped: Change;
  readonly dependents: Readonly<Record<string, Change<OpenedJobs | null>>>;
  readonly redigest: Change<OpenedJobs> | null;
  readonly counted: Counted;
}

export function partChanges(
  db: Database,
  itemId: number,
  { address, dropped, dependents, redigest }: Readonly<Omit<Part, "revision" | "counted">>,
  now: number,
) {
  const restarted = restartedItemRead(db, itemId, { address, now });

  return {
    dependents: together(dependents),
    part: sequence({
      dropped,
      fetch: { before: [], writes: restarted.writes, read: restarted.opened },
      digest: redigest ?? written([]),
    }),
  };
}

export async function partWithdrawn(
  ports: Readonly<Pick<Ports, "db" | "jobs">>,
  itemId: number,
  part: Readonly<Part>,
  { now, holding }: Readonly<{ now: number; holding: Readonly<Holding> }>,
): Promise<Withdrawn> {
  const { db } = ports;
  const committed = await committedUnlessHeld(
    db,
    { unmoved: unmoved(db, itemId, part.revision), ...partChanges(db, itemId, part, now) },
    holding,
    part.counted,
  );

  if (committed === "held") return "held";

  const { fetch, digest } = committed.part;

  await enqueueRows(ports, [
    ...Object.values(committed.dependents).flatMap((opened) => opened ?? []),
    ...fetch,
    ...(digest ?? []),
  ]);

  return "withdrawn";
}
