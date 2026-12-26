import { and, asc, desc, eq, ne, sql } from "drizzle-orm";

import { hasDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";
import { pendingRead } from "./search-index.ts";
import { PART_GROUPS } from "./search-part-groups.ts";

interface Similar {
  readonly itemId: number;
  readonly terms: ReadonlyArray<string>;
  readonly most: number;
}

function scoredParts(sourceId: number, terms: ReadonlyArray<string>) {
  const query = terms.map((term) => `"${term}"`).join(" OR ");

  const kinds = sql.join(
    PART_GROUPS.digest.map((kind) => sql`${kind}`),
    sql`, `,
  );

  return sql`(with scored as materialized (select ${searchParts.itemId} as item_id, bm25(search_words) as score from search_words join ${searchParts} on ${searchParts.id} = search_words.rowid where search_words match ${query} and ${searchParts.kind} in (${kinds}) and ${searchParts.itemId} <> ${sourceId} and ${hasDigest(searchParts.itemId)}) select item_id, score from scored) as ranked`;
}

function matchingRead(db: Database, { itemId, terms, most }: Readonly<Similar>) {
  return db
    .select({ id: sql<number>`ranked.item_id` })
    .from(scoredParts(itemId, terms))
    .groupBy(sql`ranked.item_id`)
    .orderBy(asc(sql`min(ranked.score)`), asc(sql`ranked.item_id`))
    .limit(most);
}

function neighbourRead(db: Database, { itemId, most }: Readonly<Similar>) {
  const topic = db.select({ id: items.topicId }).from(items).where(eq(items.id, itemId));

  return db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.topicId, topic), ne(items.id, itemId), hasDigest(items.id)))
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(most);
}

export async function similarItems(
  db: Database,
  similar: Readonly<Similar>,
): Promise<ReadonlyArray<number> | "indexing"> {
  const [[row], neighbours, matches = []] = await db.batch([
    pendingRead(db),
    neighbourRead(db, similar),
    ...(similar.terms.length === 0 ? [] : [matchingRead(db, similar)]),
  ]);

  if (row?.pending === 1) return "indexing";

  const ids = new Set([...matches, ...neighbours].map(({ id }) => id));

  return [...ids].slice(0, similar.most);
}
