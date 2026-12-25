import { sql } from "drizzle-orm";

import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import type { AnchoredOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import { publishSupplied } from "../../item/core/supplied-publish.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { requirementOf } from "./thread-requirements.ts";
import type { ThreadPolicy, Refusal, Requirement, ThreadPlace } from "./thread-requirements.ts";

type Published = { readonly kind: "published"; readonly created: boolean } | Refusal;

async function committed(
  db: Database,
  insert: Awaited<ReturnType<typeof publishSupplied>>["insert"],
  requirement: Readonly<Requirement> | undefined,
  { writes, precondition }: Readonly<AnchoredOutcome>,
): Promise<Published> {
  const holds =
    requirement === undefined
      ? precondition.holds
      : sql`(${precondition.holds}) and (${requirement.holds})`;

  const thread = sequence({ created: insert, published: written(writes) });
  const saved = await commit(db, { thread }, holds);

  if (saved !== null) return { kind: "published", created: saved.thread.created };

  if (requirement !== undefined && !(await guardHolds(db, requirement.holds))) {
    return requirement.refusal;
  }

  return committed(db, insert, requirement, await precondition.rebuild());
}

export async function publishThread(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<ThreadPlace>,
  thread: Readonly<StoredThread>,
  {
    supplied,
    policy,
  }: Readonly<{
    supplied: SuppliedChange;
    policy: ThreadPolicy;
  }>,
): Promise<Published> {
  const { insert, outcome } = await publishSupplied(ports, place, thread, supplied);

  return committed(ports.db, insert, requirementOf(place, thread, policy), outcome);
}
