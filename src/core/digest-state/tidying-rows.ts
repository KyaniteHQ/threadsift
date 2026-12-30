import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { UNDO_MS } from "../contract/tidying-contract.ts";
import type { TidySteps } from "../contract/tidying-contract.ts";
import type { Database } from "../kernel/database.ts";
import { DATABASE_NOW, among, inArray, listText, notInArray } from "../kernel/sql-expressions.ts";
import { digests, items, tidiedItems, tidyings } from "../schema/schema.ts";
import { digestOn, tagIdsInOrder } from "./digest-stored.ts";

const UNDONE_RUNS_KEPT = 3;

const EXPIRED = sql`(${tidyings.at} <= ${DATABASE_NOW} - ${UNDO_MS})`;

const CAN_BE_UNDONE = sql`(${tidyings.undoneAt} is null and not ${EXPIRED})`;

export function lastUndoneRuns(db: Database) {
  return db
    .select({ id: tidyings.id, steps: tidyings.steps })
    .from(tidyings)
    .where(and(isNull(tidyings.agent), isNotNull(tidyings.undoneAt)))
    .orderBy(desc(tidyings.undoneAt), desc(tidyings.id))
    .limit(UNDONE_RUNS_KEPT);
}

export function lastUndoneAre(db: Database, ids: ReadonlyArray<number>): SQL {
  const last = lastUndoneRuns(db).as("last_undone");

  return sql`(select json_group_array(id) from ${last}) = ${listText(ids)}`;
}

interface Recorded {
  readonly agent: string | null;
  readonly steps: TidySteps;
  readonly rows: ReadonlyArray<Readonly<{ id: number; title: string | null }>>;
}

export function tidyingRecorded(db: Database, { agent, steps, rows }: Readonly<Recorded>) {
  const itemIds = rows.map(({ id }) => id);
  const retitledIds = rows.flatMap(({ id, title }) => (title === null ? [] : id));
  const lastUndone = db.select({ id: sql`id` }).from(lastUndoneRuns(db).as("last_undone"));
  const expired = db.select({ id: tidyings.id }).from(tidyings).where(EXPIRED);

  return [
    db.delete(tidiedItems).where(inArray(tidiedItems.tidyingId, expired)),
    db.delete(tidyings).where(and(EXPIRED, notInArray(tidyings.id, lastUndone))),
    db.insert(tidyings).values({ at: DATABASE_NOW, agent, steps: JSON.stringify(steps) }),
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

export function standingTidyings(db: Database) {
  const itemCount = db.$count(tidiedItems, eq(tidiedItems.tidyingId, tidyings.id));
  const standing = sql`${CAN_BE_UNDONE} and exists (select 1 from ${tidiedItems} where ${tidiedItems.tidyingId} = ${tidyings}.id)`;

  return db
    .select({ id: tidyings.id, agent: tidyings.agent, steps: tidyings.steps, items: itemCount })
    .from(tidyings)
    .where(
      inArray(
        tidyings.id,
        db
          .select({ id: sql`max(${tidyings.id})` })
          .from(tidyings)
          .where(standing)
          .groupBy(sql`${tidyings.agent} is null`),
      ),
    )
    .orderBy(desc(tidyings.id));
}

export function newestTidying(db: Database) {
  return db.select({ id: tidyings.id }).from(tidyings).orderBy(desc(tidyings.id)).limit(1);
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
