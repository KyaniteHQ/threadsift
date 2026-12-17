import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import type { AnchoredOutcome } from "../../../core/kernel/job-outcome.ts";
import { guardedItemWrite, itemInsert } from "../../item/core/item-rows.ts";
import type { PendingDigest } from "../../item/core/settle.ts";
import { publishSupplied } from "../../item/core/supplied-publish.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { requirementOf } from "./thread-requirements.ts";
import type { ThreadPolicy, Refusal, Requirement, ThreadPlace } from "./thread-requirements.ts";

type Published = { readonly kind: "published"; readonly created: boolean } | Refusal;

async function commit(
  db: Database,
  place: Readonly<ThreadPlace>,
  requirement: Readonly<Requirement> | undefined,
  { writes, precondition }: Readonly<AnchoredOutcome>,
): Promise<Published> {
  const holds =
    requirement === undefined
      ? precondition.holds
      : sql`(${precondition.holds}) and (${requirement.holds})`;

  const inserted = await guardedItemWrite(
    db,
    holds,
    itemInsert(db, {
      link: place,
      originalUrl: place.address,
      savedAt: Date.now(),
      addedByToken: place.addedByToken,
    }),
    writes,
  );

  if (inserted !== null) return { kind: "published", created: inserted.length > 0 };

  if (requirement !== undefined && !(await guardHolds(db, requirement.holds))) {
    return requirement.refusal;
  }

  return commit(db, place, requirement, await precondition.rebuild());
}

export async function publishThread(
  db: Database,
  place: Readonly<ThreadPlace>,
  thread: Readonly<StoredThread>,
  {
    pendingDigest,
    policy,
  }: Readonly<{
    pendingDigest: PendingDigest | Readonly<PromiseLike<PendingDigest>>;
    policy: ThreadPolicy;
  }>,
): Promise<Published> {
  const publication = await publishSupplied(db, place, thread, pendingDigest);

  return commit(db, place, requirementOf(place, thread, policy), publication);
}
