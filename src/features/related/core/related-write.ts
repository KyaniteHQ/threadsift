import { eq, not, sql } from "drizzle-orm";

import { hasCurrentDigest } from "../../../core/digest-state/digest-stored.ts";
import type { JobWrites, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { loggedRelated } from "../../../core/log/log-writes.ts";
import { items, relatedItems } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { guardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { versionsHold } from "./related-input.ts";
import type { Version } from "./related-input.ts";
import type { RelatedResult } from "./related-task.ts";

function replacedSet(db: Database, sourceId: number, picks: RelatedResult["picks"]): JobWrites {
  const next = JSON.stringify(picks.map(({ item, reason }) => ({ item, reason })));

  return [
    ...STALE.itemChanged(
      db,
      sql`${items.id} = ${sourceId} and (select json_group_array(json_object('item', ${relatedItems.relatedId}, 'reason', ${relatedItems.reason}) order by ${relatedItems.position}) from ${relatedItems} where ${relatedItems.itemId} = ${sourceId}) <> ${next}`,
    ),
    db.delete(relatedItems).where(eq(relatedItems.itemId, sourceId)),
    db.insert(relatedItems).select(
      db
        .select({
          itemId: sql<number>`${sourceId}`.as("item_id"),
          relatedId: sql<number>`json_extract(pick.value, '$.item')`.as("related_id"),
          position: sql<number>`pick.key`.as("position"),
          reason: sql<string>`json_extract(pick.value, '$.reason')`.as("reason"),
        })
        .from(sql`json_each(${next}) as pick`),
    ),
  ];
}

export function noDigestOutcome(db: Database, itemId: number): SettledOutcome {
  return guardedOutcome(db, not(hasCurrentDigest(itemId)));
}

export function closedOutcome(db: Database, source: Version): SettledOutcome {
  return guardedOutcome(db, versionsHold({ source, sent: [] }));
}

export function emptyOutcome(db: Database, source: Version): SettledOutcome {
  return guardedOutcome(db, versionsHold({ source, sent: [] }), {
    writes: replacedSet(db, source.id, []),
  });
}

export function pickedWrites(
  db: Database,
  sourceId: number,
  picks: RelatedResult["picks"],
): JobWrites {
  return [...replacedSet(db, sourceId, picks), ...loggedRelated(db, sourceId, picks.length)];
}
