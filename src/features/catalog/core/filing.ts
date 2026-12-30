import { and, desc, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import type { DigestId } from "../../../core/contract/digest-schema.ts";
import {
  digestOn,
  digestsRetitled,
  hasAheadDigest,
  tagIdsInOrder,
} from "../../../core/digest-state/digest-stored.ts";
import { tidyingRecorded } from "../../../core/digest-state/tidying-rows.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { digests, itemRevisions, items, tags, topics } from "../../../core/schema/schema.ts";
import { itemsUnchanged } from "../../item/core/item-rows.ts";
import { filedPartWrites } from "../../item/core/search-rebuilt.ts";
import type { FiledWords } from "../../item/core/search-rebuilt.ts";
import { filingWrites, spelledAsStored } from "./catalog-names.ts";

export const TagIds = z.array(z.number().int().positive()).readonly();

export function filingReads(db: Database, which: SQL = sql`1`) {
  return [
    db
      .select({
        id: items.id,
        revision: itemRevisions.revision,
        digest: sql<DigestId | null>`${digests.id}`.as("digest_id"),
        title: digests.title,
        topicId: items.topicId,
        tagIds: tagIdsInOrder(items.id)
          .mapWith((ids: string) => TagIds.parse(JSON.parse(ids)))
          .as("tag_ids"),
      })
      .from(items)
      .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
      .leftJoin(digests, digestOn("stored"))
      .where(and(not(hasAheadDigest(items.id)), which))
      .orderBy(desc(items.savedAt), desc(items.id)),
    db.select({ id: topics.id, name: topics.name }).from(topics),
    db.select({ id: tags.id, name: tags.name }).from(tags),
  ] as const;
}

export type ReadItem = Awaited<ReturnType<typeof filingReads>[0]>[number];

export function namesById(
  rows: ReadonlyArray<Readonly<{ id: number; name: string }>>,
): ReadonlyMap<number, string> {
  return new Map(rows.map(({ id, name }) => [id, name]));
}

export function namedWords(
  { topicId, tagIds }: Readonly<Pick<ReadItem, "topicId" | "tagIds">>,
  names: Readonly<Record<"topics" | "tags", ReadonlyMap<number, string>>>,
) {
  return {
    topic: topicId === null ? null : (names.topics.get(topicId) ?? null),
    tags: tagIds.flatMap((id) => names.tags.get(id) ?? []),
  };
}

export function filed(
  db: Database,
  read: ReadonlyArray<ReadItem>,
  rows: ReadonlyArray<FiledWords>,
) {
  const changed = new Set(rows.map(({ id }) => id));
  const topicNames = rows.flatMap(({ topic }) => topic ?? []);
  const tagNames = rows.flatMap((row) => row.tags);
  const titles = jsonArrays(
    rows.flatMap(({ id, title }) => (title === null ? [] : JSON.stringify({ id, title }))),
  );

  return {
    holds: sql`${itemsUnchanged(read.filter(({ id }) => changed.has(id)))} and ${spelledAsStored(topics, topicNames)} and ${spelledAsStored(tags, tagNames)}`,
    writes: [
      ...filingWrites(db, rows),
      ...titles.map((list) => digestsRetitled(db, list)),
      ...filedPartWrites(db, rows),
      wokenBotWaits(db, { moved: { kind: "library" }, now: Date.now() }),
    ],
  };
}

export function tidyingStored(
  db: Database,
  read: ReadonlyArray<ReadItem>,
  recorded: Parameters<typeof tidyingRecorded>[1] & Readonly<{ rows: ReadonlyArray<FiledWords> }>,
) {
  const { holds, writes } = filed(db, read, recorded.rows);

  return { holds, writes: [...tidyingRecorded(db, recorded), ...writes] };
}
