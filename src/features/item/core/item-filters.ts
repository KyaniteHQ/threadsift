import { and, asc, count, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem, BatchResponse } from "drizzle-orm/batch";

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
import {
  TOPIC_COLOR,
  IS_READ,
  itemTags,
  items,
  tags,
  topics,
} from "../../../core/kernel/schema.ts";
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

  return states.length === READING_STATES.length ? undefined : inArray(READING_STATE, states);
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

type Unit = () => SQL<number>;

function sourceCounts(db: Database, filters: Readonly<ItemScope>, unit: Unit) {
  return db
    .select({ key: items.source, count: unit() })
    .from(items)
    .where(itemConditions(filters, "source"))
    .groupBy(items.source);
}

function topicCounts(db: Database, filters: Readonly<ItemScope>, unit: Unit) {
  return db
    .select({ id: items.topicId, count: unit() })
    .from(items)
    .where(and(isNotNull(items.topicId), itemConditions(filters, "topic")))
    .groupBy(items.topicId);
}

function tagCounts(db: Database, filters: Readonly<ItemScope>, unit: Unit) {
  return db
    .select({ id: itemTags.tagId, count: unit() })
    .from(itemTags)
    .innerJoin(items, eq(items.id, itemTags.itemId))
    .where(itemConditions(filters, "tag"))
    .groupBy(itemTags.tagId);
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
  return [
    sourceCounts(db, filters, unit),
    topicRows(db),
    topicCounts(db, filters, unit),
    tagRows(db),
    tagCounts(db, filters, unit),
  ] as const;
}

export function countQueries(db: Database, filters: Readonly<ItemScope>) {
  const [sources, topicList, topicCounted, tagList, tagCounted] = facetQueries(db, filters, count);

  return [totals(db), sources, topicList, topicCounted, tagList, tagCounted] as const;
}

interface Totals {
  readonly providerSaved: boolean;
  readonly total: number;
}

interface KeyCount<Key extends string> {
  readonly key: Key;
  readonly count: number;
}

interface IdCount {
  readonly id: number | null;
  readonly count: number;
}

interface TagRow {
  readonly id: number;
  readonly key: string;
  readonly name: string;
}

interface TopicRow extends TagRow {
  readonly color: number;
}

type CountResults = readonly [
  ReadonlyArray<Totals>,
  ReadonlyArray<KeyCount<Source>>,
  ReadonlyArray<TopicRow>,
  ReadonlyArray<IdCount>,
  ReadonlyArray<TagRow>,
  ReadonlyArray<IdCount>,
];

function countsById(rows: ReadonlyArray<IdCount>): (id: number) => number {
  const byId = new Map(rows.map((row) => [row.id, row.count]));

  return (id) => byId.get(id) ?? 0;
}

function tally<Key extends string>(
  keys: ReadonlyArray<Key>,
  rows: ReadonlyArray<KeyCount<Key>>,
): ReadonlyArray<KeyCount<Key>> {
  const byKey = new Map(rows.map((row) => [row.key, row.count]));

  return keys.map((key) => ({ key, count: byKey.get(key) ?? 0 }));
}

type FacetResults = readonly [
  ReadonlyArray<KeyCount<Source>>,
  ReadonlyArray<TopicRow>,
  ReadonlyArray<IdCount>,
  ReadonlyArray<TagRow>,
  ReadonlyArray<IdCount>,
];

export function facetCounts([sources, topicList, topicCounted, tagList, tagCounted]: FacetResults) {
  const topicCount = countsById(topicCounted);
  const tagCount = countsById(tagCounted);

  return {
    sources: tally(SOURCES, sources),
    topics: topicList.map(({ id, key, name, color }) => ({
      key,
      name,
      color,
      count: topicCount(id),
    })),
    tags: tagList.map(({ id, key, name }) => ({ key, name, count: tagCount(id) })),
  };
}

export function filterCounts([
  [library],
  sources,
  topicList,
  topicCounted,
  tagList,
  tagCounted,
]: CountResults): FilterCounts {
  return {
    providerSaved: library?.providerSaved ?? false,
    total: library?.total ?? 0,
    ...facetCounts([sources, topicList, topicCounted, tagList, tagCounted]),
  };
}
