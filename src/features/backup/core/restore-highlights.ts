import { and, asc, eq, exists, gt, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import {
  ItemsCursorSchema,
  KEPT_HIGHLIGHTS,
  RESTORE_ANCHOR_READ_BYTES,
  RESTORE_ANCHOR_ITEMS,
  RESTORE_ANCHOR_TOGETHER,
  entering,
} from "../../../core/contract/restore-contract.ts";
import type { JobPorts, JobWrites, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlights, items } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { anchoredOutcome } from "../../item/core/highlight-publish.ts";
import { commentDisplay, postDisplay } from "./restore-anchor-display.ts";
import type { Note } from "./restore-anchor-display.ts";
import { tallied } from "./restore-lifecycle.ts";
import type { RunProgress } from "./restore-lifecycle.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";

function anchorItem(ports: JobPorts, itemId: number, note: Note) {
  return anchoredOutcome(
    ports.db,
    { writes: [] },
    {
      itemId,
      displayed: async (snapshot) => ({
        ...(await postDisplay(ports, snapshot, note)),
        ...(await commentDisplay(ports, snapshot, note)),
      }),
    },
  );
}

function ownersAfter(db: Database, after: number) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        gt(items.id, after),
        exists(
          db
            .select({ one: sql`1` })
            .from(highlights)
            .where(eq(highlights.itemId, items.id)),
        ),
      ),
    )
    .orderBy(asc(items.id))
    .limit(RESTORE_ANCHOR_ITEMS);
}

interface Anchored {
  readonly writes: JobWrites;
  readonly holds: ReadonlyArray<Readonly<SQLWrapper>>;
  readonly last: number;
  readonly kept: number;
}

async function anchored(
  ports: JobPorts,
  owners: ReadonlyArray<Readonly<{ id: number }>>,
  after: number,
): Promise<Anchored> {
  const writes: Array<JobWrites[number]> = [];
  const holds: Array<Readonly<SQLWrapper>> = [];
  let kept = 0;
  let read = 0;
  let last = after;

  const note: Note = (heldBack, bytes) => {
    kept += heldBack;
    read += bytes;
  };

  for (let from = 0; from < owners.length; from += RESTORE_ANCHOR_TOGETHER) {
    const group = owners.slice(from, from + RESTORE_ANCHOR_TOGETHER);
    // oxlint-disable-next-line eslint/no-await-in-loop -- the loop stops at RESTORE_ANCHOR_READ_BYTES of text read, so groups of Items are anchored one after another.
    const placed = await Promise.all(group.map(({ id }) => anchorItem(ports, id, note)));

    for (const { writes: moved, precondition } of placed) {
      writes.push(...moved);
      holds.push(precondition.holds);
    }

    last = group.at(-1)?.id ?? last;

    if (read >= RESTORE_ANCHOR_READ_BYTES) break;
  }

  return { writes, holds, last, kept };
}

export async function highlightsUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
): Promise<SettledOutcome> {
  const { db } = ports;
  const { after } = ItemsCursorSchema.parse(JSON.parse(run.cursor));
  const owners = await ownersAfter(db, after);

  if (owners.length === 0) {
    return steppedUnit(db, run, entering("finish"));
  }

  const { writes, holds, last, kept } = await anchored(ports, owners, after);
  const progress: RunProgress = { cursor: JSON.stringify({ after: last }) };

  return snapshotted(
    ports,
    run,
    steppedUnit(
      db,
      run,
      kept === 0
        ? progress
        : { ...progress, dropped: tallied("dropped", [[KEPT_HIGHLIGHTS, kept]]) },
      writes,
    ),
    holds,
    (current) => highlightsUnit(ports, current),
  );
}
