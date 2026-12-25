import { and, asc, desc, eq, notInArray, sql } from "drizzle-orm";

import { searchTerms } from "../../../core/contract/search-terms.ts";
import { hasDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";
import { pendingRead } from "../../item/core/search-index.ts";
import { PART_GROUPS } from "../../item/core/search-part-groups.ts";

const FUNCTION_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

const TERMS_MAX = 12;

const CANDIDATES_MAX = 20;

export function relatedTerms({
  title,
  tags,
}: Readonly<{ title: string; tags: ReadonlyArray<string> }>): ReadonlyArray<string> {
  const words = [...tags.flatMap((tag) => searchTerms(tag)), ...searchTerms(title)];

  return [...new Set(words)].filter((word) => !FUNCTION_WORDS.has(word)).slice(0, TERMS_MAX);
}

function scoredParts(sourceId: number, terms: ReadonlyArray<string>) {
  const query = terms.map((term) => `"${term}"`).join(" OR ");

  const kinds = sql.join(
    PART_GROUPS.digest.map((kind) => sql`${kind}`),
    sql`, `,
  );

  return sql`(with scored as materialized (select ${searchParts.itemId} as item_id, bm25(search_words) as score from search_words join ${searchParts} on ${searchParts.id} = search_words.rowid where search_words match ${query} and ${searchParts.kind} in (${kinds}) and ${searchParts.itemId} <> ${sourceId} and ${hasDigest(searchParts.itemId)}) select item_id, score from scored) as ranked`;
}

function matchingRead(db: Database, sourceId: number, terms: ReadonlyArray<string>) {
  return db
    .select({ id: sql<number>`ranked.item_id` })
    .from(scoredParts(sourceId, terms))
    .groupBy(sql`ranked.item_id`)
    .orderBy(asc(sql`min(ranked.score)`), asc(sql`ranked.item_id`))
    .limit(CANDIDATES_MAX);
}

async function matchingIds(
  db: Database,
  sourceId: number,
  terms: ReadonlyArray<string>,
): Promise<ReadonlyArray<number> | "indexing"> {
  if (terms.length === 0) {
    const [row] = await pendingRead(db);

    return row?.pending === 1 ? "indexing" : [];
  }

  const [[row], rows] = await db.batch([pendingRead(db), matchingRead(db, sourceId, terms)]);

  return row?.pending === 1 ? "indexing" : rows.map(({ id }) => id);
}

export async function candidateIds(
  db: Database,
  sourceId: number,
  terms: ReadonlyArray<string>,
): Promise<ReadonlyArray<number> | "indexing"> {
  const matches = await matchingIds(db, sourceId, terms);
  if (matches === "indexing" || matches.length === CANDIDATES_MAX) return matches;

  const topic = db.select({ id: items.topicId }).from(items).where(eq(items.id, sourceId));
  const neighbours = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.topicId, topic),
        notInArray(items.id, [sourceId, ...matches]),
        hasDigest(items.id),
      ),
    )
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(CANDIDATES_MAX - matches.length);

  return [...matches, ...neighbours.map(({ id }) => id)];
}
