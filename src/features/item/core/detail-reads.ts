import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import type { DigestRule } from "../../../core/kernel/digest-stored.ts";
import { githubRepos, itemTags, items, media, tags, threads } from "../../../core/kernel/schema.ts";
import { sizedImageRows } from "../../media/core/media-reads.ts";
import { threadReads } from "../../thread/core/thread-read.ts";
import { digestRows, openRelatedPick, relatedRows } from "./digest-reads.ts";
import { highlightRows } from "./highlights.ts";
import { DETAIL_COLUMNS, selectItems } from "./item-selection.ts";
import { ITEM_TAG_ORDER } from "./item-view-columns.ts";
import { noteRows } from "./notes.ts";
import { REPOSITORY_COLUMNS } from "./repositories.ts";

function storedFileRows(db: Database, itemId: number) {
  return db
    .select({ key: media.fileKey, size: media.size })
    .from(media)
    .where(and(eq(media.itemId, itemId), eq(media.outcome, "stored"), isNotNull(media.fileKey)))
    .orderBy(asc(media.position));
}

function itemRead(db: Database, id: number, rule: DigestRule) {
  return selectItems(
    db,
    {
      ...DETAIL_COLUMNS,
      xAttribution:
        sql`(select ${threads.xAttribution} from ${threads} where ${threads.itemId} = ${items.id} order by ${threads.generation} desc limit 1)`
          .mapWith(threads.xAttribution)
          .as("x_attribution"),
      topicId: items.topicId,
      revision: sql<number>`${items.generation}`.as("post_revision"),
    },
    rule,
  ).where(eq(items.id, id));
}

function readerReads(db: Database, id: number, rule: DigestRule) {
  return [
    digestRows(db, id, rule),
    db
      .select({ name: tags.name })
      .from(itemTags)
      .innerJoin(tags, eq(tags.id, itemTags.tagId))
      .where(eq(itemTags.itemId, id))
      .orderBy(asc(ITEM_TAG_ORDER)),
    db.select(REPOSITORY_COLUMNS).from(githubRepos).where(eq(githubRepos.itemId, id)),
    ...threadReads(db, id, rule),
    highlightRows(db, id),
    noteRows(db, id),
    sizedImageRows(db, id),
    relatedRows(db, id, rule),
  ] as const;
}

export function detailReads(db: Database, id: number) {
  return db.batch([
    itemRead(db, id, "current"),
    ...readerReads(db, id, "current"),
    openRelatedPick(db, id),
  ] as const);
}

function planStatements(db: Database, id: number) {
  return [
    itemRead(db, id, "stored"),
    ...readerReads(db, id, "stored"),
    storedFileRows(db, id),
  ] as const;
}

export function planReads(db: Database, id: number) {
  return db.batch(planStatements(db, id));
}

export function stampedPlanReads(db: Database, id: number, stamp: SQL<string | null>) {
  return db.batch([
    ...planStatements(db, id),
    db.select({ stamp }).from(items).where(eq(items.id, id)),
  ] as const);
}
