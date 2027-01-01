import { and, asc, eq, isNull, not, or, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { expireAiTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { PROVIDER_FAILURES } from "../contract/digest-failure.ts";
import type { DigestFailure } from "../contract/digest-failure.ts";
import { NOT_FAILED } from "../jobs/item-status.ts";
import type { Database } from "../kernel/database.ts";
import { grokBotChosen, providerSet } from "../kernel/provider-saved.ts";
import { inArray } from "../kernel/sql-expressions.ts";
import { heldBatch, holdsNoRestore, whileOpen } from "../library-hold/restore-hold.ts";
import { items } from "../schema/schema.ts";
import { eligibleDigest, openingDigest } from "./digest-opening.ts";
import { hasCurrentDigest } from "./digest-stored.ts";
import { lookingForSortingAgain, openingPicksAgain, owedAgain } from "./sorting-again.ts";
import { openingTidying } from "./tidy-opening.ts";

const OWED_DIGESTS_PER_SWEEP = 20;

const UNUSED_PROVIDER: DigestFailure = "provider-unset";

function openingOwedDigests(
  db: Database,
  {
    provider,
    limit,
    retried,
  }: Readonly<{
    provider: Readonly<SQLWrapper>;
    limit: number | undefined;
    retried: Readonly<SQLWrapper>;
  }>,
) {
  const withoutDigest =
    and(
      sql`${provider}`,
      NOT_FAILED,
      or(isNull(items.digestMarker), sql`${retried}`),
      or(not(hasCurrentDigest(items.id)), sql`${retried}`),
      holdsNoRestore(db),
    ) ?? sql`0`;

  return openingDigest(db, {
    scope:
      limit === undefined
        ? withoutDigest
        : inArray(
            items.id,
            db
              .select({ id: items.id })
              .from(items)
              .where(eligibleDigest(withoutDigest))
              .orderBy(asc(items.id))
              .limit(limit),
          ),
    now: Date.now(),
  });
}

export async function sweepDigests(db: Database, now: number): Promise<void> {
  await whileOpen(async () => {
    const swept = await heldBatch(db, [
      lookingForSortingAgain(db, now),
      expireAiTasks(db, now),
      openingOwedDigests(db, {
        provider: grokBotChosen(),
        limit: OWED_DIGESTS_PER_SWEEP,
        retried: sql`0`,
      }),
      ...openingTidying(db, now),
    ] as const);

    if (swept === null || swept[0].length === 0) return;

    await heldBatch(db, [
      openingPicksAgain(db, now),
      ...openingTidying(db, now, owedAgain(db, "tidy", now)),
    ]);
  });
}

export function owedByProvider() {
  return eligibleDigest(
    sql`${inArray(items.digestMarker, [...PROVIDER_FAILURES, UNUSED_PROVIDER])} and ${NOT_FAILED}`,
  );
}

export function requeuingDigests(db: Database, provider: Readonly<SQLWrapper> = providerSet()) {
  return openingOwedDigests(db, {
    provider,
    limit: undefined,
    retried: eq(items.digestMarker, UNUSED_PROVIDER),
  });
}
