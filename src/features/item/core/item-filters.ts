import { and, asc, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { FilterCounts } from "../../../core/contract/filter-counts-contract.ts";
import { DEFAULT_VIEW, SOURCES } from "../../../core/contract/item-contract.ts";
import type { ItemView, Source } from "../../../core/contract/item-contract.ts";
import { SEARCH_WORDS_MAX } from "../../../core/contract/search-contract.ts";
import { searchTerms } from "../../../core/contract/search-terms.ts";
import {
  TAG_IN_USE,
  TAG_USES,
  TOPIC_IN_USE,
  TOPIC_USES,
} from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { namedItem, namingOf } from "../../../core/kernel/link-naming.ts";
import type { Naming } from "../../../core/kernel/link-naming.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { TOPIC_COLOR, itemTags, items, tags, topics } from "../../../core/schema/schema.ts";

export interface ItemFilters {
  readonly terms: ReadonlyArray<string>;
  readonly view: ItemView;
  readonly source: Source | undefined;
  readonly topic: string | undefined;
  readonly tag: string | undefined;
  readonly link: Naming | undefined;
}

export type ItemScope = Omit<ItemFilters, "terms">;

interface TypedFilters {
  readonly q?: string | undefined;
  readonly view?: ItemView | undefined;
  readonly source?: Source | undefined;
  readonly topic?: string | undefined;
  readonly tag?: string | undefined;
  readonly url?: string | undefined;
}

type Facet = "source" | "topic" | "tag";

function keyOf(typed: string | undefined): string | undefined {
  const key = typed === undefined ? "" : catalogKey(typed);

  return key === "" ? undefined : key;
}

export async function itemFilters(
  db: Database,
  typed: Readonly<TypedFilters>,
): Promise<ItemFilters> {
  return {
    terms: searchTerms(typed.q ?? "").slice(0, SEARCH_WORDS_MAX),
    view: typed.view ?? DEFAULT_VIEW,
    source: typed.source,
    topic: keyOf(typed.topic),
    tag: keyOf(typed.tag),
    link: typed.url === undefined ? undefined : await namingOf(db, typed.url),
  };
}

function facetConditions(filters: Readonly<ItemScope>): Readonly<Record<Facet, SQL | undefined>> {
  const { source, topic, tag } = filters;

  return {
    source: source === undefined ? undefined : eq(items.source, source),
    topic:
      topic === undefined
        ? undefined
        : sql`${items.topicId} in (select ${topics.id} from ${topics} where ${topics.key} = ${topic})`,
    tag:
      tag === undefined
        ? undefined
        : sql`${items.id} in (select ${itemTags.itemId} from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${tags.key} = ${tag})`,
  };
}

function shownIn(view: ItemView): SQL | undefined {
  return view === "all" ? undefined : eq(items.opened, false);
}

export function itemConditions(filters: Readonly<ItemScope>, skipping?: Facet): SQL | undefined {
  const chosen = Object.entries(facetConditions(filters))
    .filter(([facet]) => facet !== skipping)
    .map(([, condition]) => condition);

  return and(
    shownIn(filters.view),
    filters.link === undefined ? undefined : namedItem(filters.link),
    ...chosen,
  );
}

interface FacetRow {
  readonly facet: Facet;
  readonly key: string | number;
  readonly count: number;
}

function facetFields(facet: Facet, key: SQLiteColumn, unit: SQL<number>) {
  return {
    facet: sql<Facet>`${facet}`.as("facet"),
    key: sql<string | number>`${key}`.as("facet_key"),
    count: unit.as("facet_count"),
  };
}

function facetRows(db: Database, filters: Readonly<ItemScope>, found: SQL | undefined) {
  const tagged = itemConditions(filters, "tag");
  const searched = found === undefined ? [] : [db.$with("found", {}).as(found)];
  const unit = found === undefined ? count() : sql<number>`sum(found.units)`;
  const from = (table: SQLiteTable, itemId: SQLiteColumn) =>
    found === undefined ? table : sql`found cross join ${table} on ${itemId} = found.id`;

  return unionAll(
    db
      .with(...searched)
      .select(facetFields("source", items.source, unit))
      .from(from(items, items.id))
      .where(itemConditions(filters, "source"))
      .groupBy(items.source),
    db
      .select(facetFields("topic", items.topicId, unit))
      .from(from(items, items.id))
      .where(and(isNotNull(items.topicId), itemConditions(filters, "topic")))
      .groupBy(items.topicId),
    db
      .select(facetFields("tag", itemTags.tagId, unit))
      .from(from(itemTags, itemTags.itemId))
      .where(
        tagged === undefined
          ? undefined
          : inArray(itemTags.itemId, db.select({ id: items.id }).from(items).where(tagged)),
      )
      .groupBy(itemTags.tagId),
  );
}

function topicRows(db: Database) {
  return db
    .select({ id: topics.id, key: topics.key, name: topics.name, color: TOPIC_COLOR })
    .from(topics)
    .where(TOPIC_IN_USE)
    .orderBy(desc(TOPIC_USES), asc(topics.id));
}

function tagRows(db: Database) {
  return db
    .select({ id: tags.id, key: tags.key, name: tags.name })
    .from(tags)
    .where(TAG_IN_USE)
    .orderBy(desc(TAG_USES), asc(tags.id));
}

function totals(db: Database) {
  return db
    .select({
      providerSaved: sql<boolean>`${providerSet()}`.mapWith(Boolean),
      total: count(),
    })
    .from(items);
}

export function facetQueries(db: Database, filters: Readonly<ItemScope>, found?: SQL) {
  return [facetRows(db, filters, found), topicRows(db), tagRows(db)] as const;
}

export function countQueries(db: Database, filters: Readonly<ItemScope>, found?: SQL) {
  return [totals(db), ...facetQueries(db, filters, found)] as const;
}

interface Totals {
  readonly providerSaved: boolean;
  readonly total: number;
}

interface TagRow {
  readonly id: number;
  readonly key: string;
  readonly name: string;
}

interface TopicRow extends TagRow {
  readonly color: number;
}

type FacetResults = readonly [
  ReadonlyArray<FacetRow>,
  ReadonlyArray<TopicRow>,
  ReadonlyArray<TagRow>,
];

type CountResults = readonly [ReadonlyArray<Totals>, ...FacetResults];

export function facetCounts([rows, topicList, tagList]: FacetResults) {
  const countsOf = (facet: Facet) => {
    const byKey = new Map(
      rows.filter((row) => row.facet === facet).map((row) => [row.key, row.count]),
    );

    return (key: string | number) => byKey.get(key) ?? 0;
  };
  const sourceCount = countsOf("source");
  const topicCount = countsOf("topic");
  const tagCount = countsOf("tag");

  return {
    sources: SOURCES.map((key) => ({ key, count: sourceCount(key) })),
    topics: topicList.map(({ id, key, name, color }) => ({
      key,
      name,
      color,
      count: topicCount(id),
    })),
    tags: tagList.map(({ id, key, name }) => ({ key, name, count: tagCount(id) })),
  };
}

export function filterCounts([[library], ...facets]: CountResults): FilterCounts {
  return {
    providerSaved: library?.providerSaved ?? false,
    total: library?.total ?? 0,
    ...facetCounts(facets),
  };
}
