import { digestAfterFetch } from "../../../core/digest-state/digest-opening.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sequence } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { itemRedigested } from "../../item/core/content-withdraw.ts";
import type { Redigested } from "../../item/core/content-withdraw.ts";
import { digestWithdrawn } from "./x-derived-withdraw.ts";

export function redigested(
  db: Database,
  itemId: number,
  { generation, ...replaced }: Readonly<Redigested>,
): Change<OpenedJobs> {
  const digest = digestAfterFetch(db, { itemId, unchanged: false });
  const steps = sequence({
    digest: digestWithdrawn(db, itemId),
    item: itemRedigested(db, itemId, { ...replaced, generation: generation + 1 }),
    opened: { before: [], writes: digest.writes, read: digest.opened },
  });

  return { ...steps, read: (resultOf) => steps.read(resultOf).opened };
}
