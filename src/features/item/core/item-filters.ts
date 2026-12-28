import { and, asc, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import { unionAll } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { FilterCounts } from "../../../core/contract/filter-counts-contract.ts";
import {
  DEFAULT_VIEW,
  READING_STATES,
  SOURCES,
  VIEW_STATES,
} from "../../../core/contract/item-contract.ts";
import type { ItemView, ReadingState, Source } from "../../../core/contract/item-contract.ts";
import { SearchIndexing } from "../../../core/contract/search-indexing.ts";
import { searchTerms } from "../../../core/contract/search-terms.ts";
import { TAG_USES, TOPIC_USES } from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { namedItem, namingOf } from "../../../core/kernel/link-naming.ts";
import type { Naming } from "../../../core/kernel/link-naming.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { inArray, among } from "../../../core/kernel/sql-expressions.ts";
import {
  TOPIC_COLOR,
  IS_READ,
  itemTags,
  items,
  tags,
  topics,
} from "../../../core/schema/schema.ts";
import { pendingRead } from "./search-index.ts";
import { matching } from "./search.ts";

export interface ItemFilters {
  readonly terms: ReadonlyArray<string>;
  readonly view: ItemView;
  readonly source: Source | undefined;
  readonly topic: string | undefined;
  readonly tag: string | undefined;
  readonly link: Naming | undefined;
}

export type ItemScope = Omit<ItemFilters, "terms"> & { readonly match: SQL | undefined };

interface TypedFilters {
  readonly q?: string | undefined;
  readonly view?: ItemView | undefined;
  readonly source?: Source | undefined;
  readonly topic?: string | undefined;
  readonly tag?: string | undefined;
  readonly url?: string | undefined;
}

const READING_STATE = sql<ReadingState>`case when ${IS_READ} then 'read' when ${items.readingProgress} is null then 'unread' else 'started' end`;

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
    terms: searchTerms(typed.q ?? ""),
    view: typed.view ?? DEFAULT_VIEW,
    source: typed.source,
    topic: keyOf(typed.topic),
    tag: keyOf(typed.tag),
    link: typed.url === undefined ? undefined : await namingOf(db, typed.url),
  };
}

export function listScope(filters: Readonly<ItemFilters>): ItemScope {
  return {
    ...filters,
    match: filters.terms.length === 0 ? undefined : matching(filters.terms),
  };
}

type Reads = readonly [BatchItem<"sqlite">, ...Array<BatchItem<"sqlite">>];

export async function searchSnapshot<Queries extends Reads>(
  db: Database,
  searching: boolean,
  reads: Queries,
): Promise<BatchResponse<Queries>> {
  if (!searching) return db.batch(reads);

  const [[row], ...rows] = await db.batch([pendingRead(db), ...reads]);

  if (row?.pending === 1) throw new SearchIndexing();

  return rows;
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

export function shownIn(view: ItemView): SQL | undefined {
  const states = VIEW_STATES[view];

  return states.length === READING_STATES.length ? undefined : among(READING_STATE, states);
}

export function itemConditions(filters: Readonly<ItemScope>, skipping?: Facet): SQL | undefined {
  const chosen = Object.entries(facetConditions(filters))
    .filter(([facet]) => facet !== skipping)
    .map(([, condition]) => condition);

  return and(
    filters.match,
    shownIn(filters.view),
    filters.link === undefined ? undefined : namedItem(filters.link),
    ...chosen,
  );
}

type Unit = (itemId: Readonly<SQLWrapper>) => SQL<number>;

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

function matchedOnce(db: Database, match: SQL | undefined) {
  if (match === undefined) return { from: db, matched: () => match };

  const found = db.$with("found").as(db.selectDistinct({ id: items.id }).from(items).where(match));

  return {
    from: db.with(found),
    matched: (itemId: SQLiteColumn) => inArray(itemId, sql`(select ${found.id} from ${found})`),
  };
}

function facetRows(db: Database, { match, ...filters }: Readonly<ItemScope>, unit: Unit) {
  const { from, matched } = matchedOnce(db, match);
  const scope = { ...filters, match: matched(items.id) };
  const tagged = itemConditions({ ...filters, match: undefined }, "tag");

  return unionAll(
    from
      .select(facetFields("source", items.source, unit(items.id)))
      .from(items)
      .where(itemConditions(scope, "source"))
      .groupBy(items.source),
    db
      .select(facetFields("topic", items.topicId, unit(items.id)))
      .from(items)
      .where(and(isNotNull(items.topicId), itemConditions(scope, "topic")))
      .groupBy(items.topicId),
    db
      .select(facetFields("tag", itemTags.tagId, unit(itemTags.itemId)))
      .from(itemTags)
      .where(
        and(
          matched(itemTags.itemId),
          tagged === undefined
            ? undefined
            : inArray(itemTags.itemId, db.select({ id: items.id }).from(items).where(tagged)),
        ),
      )
      .groupBy(itemTags.tagId),
  );
}

function topicRows(db: Database) {
  return db
    .select({ id: topics.id, key: topics.key, name: topics.name, color: TOPIC_COLOR })
    .from(topics)
    .orderBy(desc(TOPIC_USES), asc(topics.id));
}

function tagRows(db: Database) {
  return db
    .select({ id: tags.id, key: tags.key, name: tags.name })
    .from(tags)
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

export function facetQueries(db: Database, filters: Readonly<ItemScope>, unit: Unit) {
  return [facetRows(db, filters, unit), topicRows(db), tagRows(db)] as const;
}

export function countQueries(db: Database, filters: Readonly<ItemScope>) {
  return [totals(db), ...facetQueries(db, filters, () => count())] as const;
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
