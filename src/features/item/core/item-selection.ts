import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { ItemSort } from "../../../core/contract/item-contract.ts";
import { cursorAfter, formatCursor } from "../../../core/contract/item-cursor.ts";
import type { ItemCursor } from "../../../core/contract/item-cursor.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import type { FreshAddress } from "../../../core/contract/stored-address.ts";
import { DIGEST_VIEW_COLUMNS, digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { DigestRule } from "../../../core/digest-state/digest-stored.ts";
import { STATUS_VIEW_COLUMNS } from "../../../core/jobs/item-status.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { among, inArray } from "../../../core/kernel/sql-expressions.ts";
import {
  IS_READ,
  digests,
  githubRepos,
  itemRevisions,
  items,
} from "../../../core/schema/schema.ts";
import {
  countQueries,
  filterCounts,
  itemConditions,
  listScope,
  searchSnapshot,
} from "./item-filters.ts";
import type { ItemFilters, ItemScope } from "./item-filters.ts";
import { LIST_CARD_COLUMNS, VIEW_INPUT_COLUMNS } from "./item-view-columns.ts";
import { FILLABLE_COLUMNS } from "./thread-view-columns.ts";

const ITEM_IDENTITY = {
  id: items.id,
  source: items.source,
  kind: items.kind,
  normalizedUrl: items.normalizedUrl,
  originalUrl: items.originalUrl,
  savedAt: items.savedAt,
  postedAt: items.postedAt,
  title: items.title,
  author: items.author,
  community: items.community,
};

export const READING_COLUMNS = {
  revision:
    sql<number>`(select ${itemRevisions.revision} from ${itemRevisions} where ${itemRevisions.itemId} = ${items.id})`.as(
      "revision",
    ),
  readingProgress: items.readingProgress,
  readToEnd: IS_READ.mapWith(Boolean).as("is_read"),
};

const ITEM_FETCHED = {
  fetchedAt: items.fetchedAt,
  ...READING_COLUMNS,
  reason: items.reason,
  fetch: items.fetch,
  xNote: items.xNote,
};

const ITEM_COLUMNS = { ...ITEM_IDENTITY, ...ITEM_FETCHED };

const LISTED_COLUMNS = { ...ITEM_COLUMNS, ...LIST_CARD_COLUMNS };

export const DETAIL_COLUMNS = {
  ...ITEM_IDENTITY,
  postText: items.postText,
  postTextKey: items.postTextKey,
  ...ITEM_FETCHED,
};

export function selectItems<Fields extends typeof ITEM_COLUMNS>(
  db: Database,
  fields: Fields,
  rule: DigestRule = "current",
) {
  return db
    .select({
      ...fields,
      shownTitle: itemTitle(),
      ...STATUS_VIEW_COLUMNS,
      ...DIGEST_VIEW_COLUMNS,
      inputs: VIEW_INPUT_COLUMNS,
      ...FILLABLE_COLUMNS,
      stars: githubRepos.stars,
    })
    .from(items)
    .leftJoin(digests, digestOn(rule))
    .leftJoin(githubRepos, eq(githubRepos.itemId, items.id));
}

function listedItems(db: Database) {
  return selectItems(db, LISTED_COLUMNS);
}

export type ListedItemRow = Awaited<ReturnType<typeof listedItems>>[number];

export type ItemKey =
  | { readonly id: number }
  | { readonly normalizedUrl: FreshAddress }
  | { readonly normalizedUrls: ReadonlyArray<FreshAddress> };

function keyed(key: Readonly<ItemKey>): SQL {
  if ("id" in key) return eq(items.id, key.id);

  return "normalizedUrl" in key
    ? eq(items.normalizedUrl, key.normalizedUrl)
    : among(items.normalizedUrl, key.normalizedUrls);
}

export function itemRead(db: Database, key: Readonly<ItemKey>) {
  return listedItems(db).where(keyed(key));
}

export async function itemFound(
  db: Database,
  key: Readonly<ItemKey>,
): Promise<ListedItemRow | undefined> {
  const [item] = await itemRead(db, key);

  return item;
}

export const ORDER = {
  "saved-newest": [desc(items.savedAt), desc(items.id)],
  "saved-oldest": [asc(items.savedAt), asc(items.id)],
  "posted-newest": [desc(items.postedAt), desc(items.id)],
} as const satisfies Readonly<Record<ItemSort, ReadonlyArray<SQL>>>;

function afterCursor(cursor: Readonly<ItemCursor>): SQL {
  switch (cursor.sort) {
    case "saved-newest":
      return sql`(${items.savedAt}, ${items.id}) < (${cursor.savedAt}, ${cursor.id})`;
    case "saved-oldest":
      return sql`(${items.savedAt}, ${items.id}) > (${cursor.savedAt}, ${cursor.id})`;
    case "posted-newest":
      return cursor.postedAt === null
        ? sql`${items.postedAt} is null and ${items.id} < ${cursor.id}`
        : sql`(${items.postedAt}, ${items.id}) < (${cursor.postedAt}, ${cursor.id})`;
    default:
      return cursor satisfies never;
  }
}

function pageQuery(db: Database, filters: Readonly<ItemScope>, sort: ItemSort, position?: SQL) {
  const shown = db
    .select({ id: items.id })
    .from(items)
    .where(and(itemConditions(filters), position))
    .orderBy(...ORDER[sort])
    .limit(PAGE_SIZE + 1);

  return listedItems(db)
    .where(inArray(items.id, shown))
    .orderBy(...ORDER[sort]);
}

function itemPage(rows: ReadonlyArray<ListedItemRow>, sort: ItemSort) {
  return pageTail(rows, PAGE_SIZE, (last) => formatCursor(cursorAfter(sort, last)));
}

function pagesAfter(db: Database, filters: Readonly<ItemScope>, cursor: Readonly<ItemCursor>) {
  const dated = pageQuery(db, filters, cursor.sort, afterCursor(cursor));

  if (cursor.sort !== "posted-newest" || cursor.postedAt === null) return [dated] as const;

  return [dated, pageQuery(db, filters, cursor.sort, sql`${items.postedAt} is null`)] as const;
}

async function rowsAfter(db: Database, filters: Readonly<ItemScope>, cursor: Readonly<ItemCursor>) {
  const [dated, undated = []] = await searchSnapshot(
    db,
    filters.match !== undefined,
    pagesAfter(db, filters, cursor),
  );

  return [...dated, ...undated].slice(0, PAGE_SIZE + 1);
}

export type ItemPlace = ItemCursor | { readonly sort: ItemSort };

export async function listItems(
  db: Database,
  filters: Readonly<ItemFilters>,
  place: Readonly<ItemPlace>,
) {
  const { sort } = place;
  const cursor = "id" in place ? place : null;
  const scope = listScope(filters);

  if (cursor !== null) {
    return { ...itemPage(await rowsAfter(db, scope, cursor), sort), counts: null };
  }

  const [rows, ...counted] = await searchSnapshot(db, scope.match !== undefined, [
    pageQuery(db, scope, sort),
    ...countQueries(db, scope),
  ]);

  return { ...itemPage(rows, sort), counts: filterCounts(counted) };
}

export function getListedItem(db: Database, id: number): Promise<ListedItemRow | undefined> {
  return itemFound(db, { id });
}
