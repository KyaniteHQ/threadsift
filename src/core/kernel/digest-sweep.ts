import { and, asc, eq, inArray, isNull, not, or, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { expireAiTasks } from "./ai-task-rows.ts";
import type { Database } from "./database.ts";
import { eligibleDigest, openingDigest } from "./digest-opening.ts";
import { hasCurrentDigest } from "./digest-stored.ts";
import { NOT_FAILED } from "./item-status.ts";
import { grokBotChosen, providerSet } from "./provider-saved.ts";
import { heldBatch, holdsNoRestore, whileOpen } from "./restore-hold.ts";
import { items } from "./schema.ts";

const OWED_DIGESTS_PER_SWEEP = 20;

function owedDigests(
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
      not(hasCurrentDigest(items.id)),
      holdsNoRestore(db),
    ) ?? sql`0`;

  return [
    openingDigest(db, {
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
    }),
  ] as const;
}

export async function sweepDigests(db: Database, now: number): Promise<void> {
  await whileOpen(() => heldBatch(db, [expireAiTasks(db, now)] as const));
  await db.batch(
    owedDigests(db, {
      provider: grokBotChosen(),
      limit: OWED_DIGESTS_PER_SWEEP,
      retried: sql`0`,
    }),
  );
}

export function requeuedDigests(db: Database) {
  return owedDigests(db, {
    provider: providerSet(),
    limit: undefined,
    retried: eq(items.digestMarker, "key-refused"),
  });
}
