import { digestAfterFetch } from "../../../core/digest-state/digest-opening.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sequence, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { redigestedItem } from "../../item/core/item-withdrawal.ts";
import type { Redigested } from "../../item/core/item-withdrawal.ts";
import { latestThreadMoved } from "../../thread/core/thread-removal.ts";
import { digestWithdrawn } from "./x-derived-withdraw.ts";

export function redigested(
  db: Database,
  itemId: number,
  { generation, ...replaced }: Readonly<Redigested>,
): Change<OpenedJobs> {
  const digest = digestAfterFetch(db, { itemId, unchanged: false });
  const next = generation + 1;
  const steps = sequence({
    digest: digestWithdrawn(db, itemId),
    thread: written(latestThreadMoved(db, itemId, next)),
    item: written(redigestedItem(db, itemId, { ...replaced, generation: next })),
    opened: { before: [], writes: digest.writes, read: digest.opened },
  });

  return { ...steps, read: (resultOf) => steps.read(resultOf).opened };
}
