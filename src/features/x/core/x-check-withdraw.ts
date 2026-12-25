import { and, eq, sql } from "drizzle-orm";

import { closeItemJobs } from "../../../core/jobs/job-close.ts";
import { enqueueRows, openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { beforeWrites, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { emptiedItem, itemContentDropped } from "../../item/core/item-withdrawal.ts";
import { itemMediaDropped } from "../../media/core/media-removal.ts";
import { itemThreadDropped } from "../../thread/core/thread-removal.ts";
import type { Counted, Holding } from "./x-check-state.ts";
import { dependentsWithdrawn, digestWithdrawn } from "./x-derived-withdraw.ts";
import { awaitsWithdrawal, committedUnlessHeld, unmoved } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly, itemFileKeys } from "./x-withdraw-files.ts";

export type WithdrawPorts = Pick<Ports, "db" | "files" | "jobs">;

type After =
  | "absent"
  | { readonly kind: "refresh"; readonly address: string; readonly revision: number };

function jobsRestarted(
  db: Database,
  itemId: number,
  after: After,
  now: number,
): Change<OpenedJobs> {
  const closed = closeItemJobs(db, sql`${itemId}`);

  if (after === "absent") return { before: [], writes: closed, read: () => [] };

  const opening = openingItemJob(db, {
    kind: "fetch",
    address: after.address,
    now,
    where: eq(items.id, itemId),
  });

  return { before: [], writes: [...closed, opening], read: (resultOf) => resultOf(opening) };
}

export function postDataWithdrawn(db: Database, itemId: number, after: After, now: number) {
  return {
    ...dependentsWithdrawn(db, itemId, now),
    digest: digestWithdrawn(db, itemId),
    jobs: jobsRestarted(db, itemId, after, now),
    content: written(itemContentDropped(db, itemId)),
    thread: written(itemThreadDropped(db, itemId)),
    media: written([itemMediaDropped(db, itemId)]),
    item: written(emptiedItem(db, itemId, after === "absent" ? "absent" : "refetch")),
  };
}

function countedWithdrawal(db: Database, itemId: number, after: After): Counted {
  const stored = eq(items.id, itemId);

  if (after !== "absent") {
    const refetched = db.$count(items, stored);

    return { removed: refetched, refreshed: refetched };
  }

  return { removed: db.$count(items, and(stored, awaitsWithdrawal())), refreshed: 0 };
}

export async function withdrawnPost(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  after: After,
  now: number,
  holding: Readonly<Holding>,
): Promise<Withdrawn> {
  const { db } = ports;
  if (after === "absent" && !(await db.$count(items, eq(items.id, itemId)))) return "withdrawn";

  const committed = await committedUnlessHeld(
    db,
    {
      files: itemFileKeys(db, itemId),
      unmoved: after === "absent" ? beforeWrites([]) : unmoved(db, itemId, after.revision),
      ...postDataWithdrawn(db, itemId, after, now),
    },
    holding,
    countedWithdrawal(db, itemId, after),
  );

  if (committed === "held") return "held";

  await enqueueRows(ports, [...committed.topic, ...committed.jobs]);
  await deletedFilesQuietly(ports, itemId, committed.files);

  return "withdrawn";
}
