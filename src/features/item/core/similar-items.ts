import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { hasCurrentDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";

const COMPARED: ReadonlyArray<SearchPartKind> = ["digest-title", "key-points", "tags"];

interface Similar {
  readonly itemId: number;
  readonly terms: ReadonlyArray<string>;
  readonly most: number;
}

function scoredParts(sourceId: number, terms: ReadonlyArray<string>) {
  const query = terms.map((term) => `"${term}"`).join(" OR ");

  const kinds = sql.join(
    COMPARED.map((kind) => sql`${kind}`),
    sql`, `,
  );

  return sql`(with scored as materialized (select ${searchParts.itemId} as item_id, bm25(search_words) as score from search_words join ${searchParts} on ${searchParts.id} = search_words.rowid where search_words match ${query} and ${searchParts.kind} in (${kinds}) and ${searchParts.itemId} <> ${sourceId} and ${hasCurrentDigest(searchParts.itemId)}) select item_id, score from scored) as ranked`;
}

function matches({ itemId, terms, most }: Readonly<Similar>): SQL {
  return sql`select item_id, row_number() over (order by best, item_id) as place from (select ranked.item_id, min(ranked.score) as best from ${scoredParts(itemId, terms)} group by ranked.item_id order by best, ranked.item_id limit ${most})`;
}

function neighbours(db: Database, { itemId, most }: Readonly<Similar>): SQL {
  const topic = db.select({ id: items.topicId }).from(items).where(eq(items.id, itemId));

  const newest = db
    .select({ id: items.id, savedAt: items.savedAt })
    .from(items)
    .where(and(eq(items.topicId, topic), ne(items.id, itemId), hasCurrentDigest(items.id)))
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(most);

  return sql`select id as item_id, ${most} + row_number() over (order by saved_at desc, id desc) as place from ${newest}`;
}

export function similarItems(db: Database, similar: Readonly<Similar>) {
  const near = neighbours(db, similar);
  const found = similar.terms.length === 0 ? near : sql`${matches(similar)} union all ${near}`;
  const place = sql<number>`min(found.place)`.as("similar_place");

  return db
    .select({ id: sql<number>`found.item_id`.as("similar_id"), place })
    .from(sql`(${found}) as found`)
    .groupBy(sql`found.item_id`)
    .orderBy(asc(place))
    .limit(similar.most)
    .as("similar");
}
