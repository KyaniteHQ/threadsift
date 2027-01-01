import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { UNDO_MS } from "../contract/tidying-contract.ts";
import type { RecordedSteps, TidySteps } from "../contract/tidying-contract.ts";
import { lastRunOf, seen } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { itemTitle } from "../kernel/item-title.ts";
import { DATABASE_NOW, among, inArray, listText, notInArray } from "../kernel/sql-expressions.ts";
import { digests, items, tidiedItems, tidyings } from "../schema/schema.ts";
import { digestOn, retitled, tagIdsInOrder } from "./digest-stored.ts";

const UNDONE_RUNS_KEPT = 3;

const EXPIRED = sql`(${tidyings.at} <= ${DATABASE_NOW} - ${UNDO_MS})`;

const CAN_BE_UNDONE = sql`(${tidyings.undoneAt} is null and not ${EXPIRED})`;

export function lastUndoneRuns(db: Database) {
  return db
    .select({ id: tidyings.id, steps: tidyings.steps })
    .from(tidyings)
    .where(and(isNull(tidyings.caller), isNotNull(tidyings.undoneAt)))
    .orderBy(desc(tidyings.undoneAt), desc(tidyings.id))
    .limit(UNDONE_RUNS_KEPT);
}

export function lastUndoneAre(db: Database, ids: ReadonlyArray<number>): SQL {
  const last = lastUndoneRuns(db).as("last_undone");

  return sql`(select json_group_array(id) from ${last}) = ${listText(ids)}`;
}

interface Recorded {
  readonly caller: string | null;
  readonly steps: TidySteps;
  readonly rows: ReadonlyArray<Readonly<{ id: number; title: string | null }>>;
}

export function tidyingRecorded(db: Database, { caller, steps, rows }: Readonly<Recorded>) {
  const itemIds = rows.map(({ id }) => id);
  const retitledIds = retitled(rows).map(({ id }) => id);
  const recorded: RecordedSteps = { ...steps, items: itemIds.length };
  const lastUndone = db.select({ id: sql`id` }).from(lastUndoneRuns(db).as("last_undone"));
  const expired = db.select({ id: tidyings.id }).from(tidyings).where(EXPIRED);

  return [
    db.delete(tidiedItems).where(inArray(tidiedItems.tidyingId, expired)),
    db.delete(tidyings).where(and(EXPIRED, notInArray(tidyings.id, lastUndone))),
    db.insert(tidyings).values({ at: DATABASE_NOW, caller, steps: JSON.stringify(recorded) }),
    db.insert(tidiedItems).select(
      db
        .select({
          tidyingId: sql<number>`(select max(${tidyings}.id) from ${tidyings})`.as("tidying_id"),
          itemId: items.id,
          digestId: digests.id,
          title: sql<
            string | null
          >`iif(${among(items.id, retitledIds)}, ${digests.title}, null)`.as("title"),
          topicId: items.topicId,
          tagIds: tagIdsInOrder(items.id).as("tag_ids"),
        })
        .from(items)
        .leftJoin(digests, digestOn("stored"))
        .where(among(items.id, itemIds)),
    ),
  ] as const;
}

const DISMISSED_UNTIL = lastRunOf(
  sql`iif(${tidyings.caller} is null, ${seen("tidied")}, ${seen("corrected")})`,
);

export function standingReads(db: Database) {
  const itemCount = db.$count(tidiedItems, eq(tidiedItems.tidyingId, tidyings.id));
  const standing = sql`${CAN_BE_UNDONE} and exists (select 1 from ${tidiedItems} where ${tidiedItems.tidyingId} = ${tidyings}.id)`;
  const newest = inArray(
    tidyings.id,
    db
      .select({ id: sql`max(${tidyings.id})` })
      .from(tidyings)
      .where(standing)
      .groupBy(sql`${tidyings.caller} is null`),
  );
  const shown = and(newest, sql`${tidyings.id} > coalesce(${DISMISSED_UNTIL}, 0)`);

  return [
    db
      .select({ id: tidyings.id, caller: tidyings.caller, steps: tidyings.steps, left: itemCount })
      .from(tidyings)
      .where(shown)
      .orderBy(desc(tidyings.id)),
    db
      .select({ tidyingId: tidiedItems.tidyingId, id: items.id, title: itemTitle() })
      .from(tidyings)
      .innerJoin(tidiedItems, eq(tidiedItems.tidyingId, tidyings.id))
      .innerJoin(items, eq(items.id, tidiedItems.itemId))
      .leftJoin(digests, digestOn("stored"))
      .where(and(isNotNull(tidyings.caller), shown))
      .orderBy(desc(items.id)),
  ] as const;
}

function goingBack(id: number) {
  return sql`${tidiedItems.tidyingId} = ${id} and ${tidiedItems.digestId} is (select ${digests.id} from ${digests} where ${digests.itemId} = ${tidiedItems.itemId}) and not exists (select 1 from ${tidiedItems} as later where later.item_id = ${tidiedItems.itemId} and later.tidying_id > ${id})`;
}

export function undoReads(db: Database, id: number) {
  return {
    run: db
      .select({
        undoneAt: tidyings.undoneAt,
        open: CAN_BE_UNDONE.mapWith(Boolean),
        kept: db.$count(tidiedItems, eq(tidiedItems.tidyingId, id)),
      })
      .from(tidyings)
      .where(eq(tidyings.id, id)),
    before: db.select().from(tidiedItems).where(goingBack(id)),
    itemIds: db.selectDistinct({ id: tidiedItems.itemId }).from(tidiedItems).where(goingBack(id)),
  };
}

export function canBeUndone(id: number): SQL {
  return sql`exists (select 1 from ${tidyings} where ${tidyings.id} = ${id} and ${CAN_BE_UNDONE})`;
}

export function tidyingUndone(db: Database, id: number, wentBack: ReadonlyArray<number>) {
  return [
    db
      .delete(tidiedItems)
      .where(and(eq(tidiedItems.tidyingId, id), among(tidiedItems.itemId, wentBack))),
    db.update(tidyings).set({ undoneAt: DATABASE_NOW }).where(eq(tidyings.id, id)),
  ] as const;
}

export function tidiedItemDropped(db: Database, itemId: number) {
  return db.delete(tidiedItems).where(eq(tidiedItems.itemId, itemId));
}

export function tidyingsCleared(db: Database, when: Readonly<SQLWrapper>) {
  return db.delete(tidyings).where(sql`${when}`);
}
