import { asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SubqueryWithSelection } from "drizzle-orm/sqlite-core";

import {
  DIGEST_VIEW_COLUMNS,
  ITEM_TAG_ORDER,
  digestOn,
} from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digests, highlights, itemTags, items, notes, tags } from "../../../core/schema/schema.ts";
import { relatedOfItems } from "../../item/core/digest-reads.ts";
import { storedFilesOfItems } from "../../item/core/media-reads.ts";
import { POST_TEXT_FILE, postTextOf } from "../../item/core/post-text.ts";
import {
  STORED_COMMENTS,
  STORED_THREAD_COLUMNS,
  keptNodesOfItem,
  keptRowsOfItems,
} from "../../item/core/thread-read.ts";
import { itemFilePlan } from "./item-files.ts";
import type { PlannedItemFiles } from "./item-files.ts";

function plannedItems(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      id: items.id,
      source: items.source,
      kind: items.kind,
      originalUrl: items.originalUrl,
      author: items.author,
      community: items.community,
      postedAt: items.postedAt,
      savedAt: items.savedAt,
      fetchedAt: items.fetchedAt,
      postText: items.postText,
      ...POST_TEXT_FILE,
      shownTitle: itemTitle().as("shown_title"),
      topicId: items.topicId,
      digestTopic: DIGEST_VIEW_COLUMNS.digestTopic,
      summary: digests.summary,
      keyPoints: digests.keyPoints,
      noteBody: notes.body,
      ...STORED_THREAD_COLUMNS,
    })
    .from(items)
    .leftJoin(digests, digestOn("stored"))
    .leftJoin(notes, eq(notes.itemId, items.id))
    .where(among(items.id, itemIds));
}

function plannedReads(db: Database, itemIds: ReadonlyArray<number>) {
  return db.batch([
    plannedItems(db, itemIds),
    db
      .select({ itemId: itemTags.itemId, name: tags.name })
      .from(itemTags)
      .innerJoin(tags, eq(tags.id, itemTags.tagId))
      .where(among(itemTags.itemId, itemIds))
      .orderBy(asc(itemTags.itemId), asc(ITEM_TAG_ORDER)),
    db
      .select({
        itemId: highlights.itemId,
        exact: highlights.exact,
        status: highlights.status,
      })
      .from(highlights)
      .where(among(highlights.itemId, itemIds))
      .orderBy(asc(highlights.itemId), asc(highlights.id)),
    keptRowsOfItems(db, itemIds),
    storedFilesOfItems(db, itemIds),
    relatedOfItems(db, itemIds),
  ] as const);
}

type PlannedRows = Awaited<ReturnType<typeof plannedReads>>;

export interface PlannedItem {
  readonly links: Readonly<
    Pick<PlannedRows[0][number], "topicId" | "digestTopic"> & { related: PlannedRows[5] }
  >;
  readonly files: PlannedItemFiles;
}

type ItemPlans = ReadonlyMap<number, () => Promise<PlannedItem>>;

async function readItemPlans(
  { db, files }: Readonly<Pick<Ports, "db" | "files">>,
  itemIds: ReadonlyArray<number>,
): Promise<ItemPlans> {
  const [rows, tagRows, highlightRows, commentRows, fileRows, relatedRows] = await plannedReads(
    db,
    itemIds,
  );
  const tagsOf = Map.groupBy(tagRows, ({ itemId }) => itemId);
  const highlightsOf = Map.groupBy(highlightRows, ({ itemId }) => itemId);
  const commentsOf = Map.groupBy(commentRows, ({ itemId }) => itemId);
  const filesOf = Map.groupBy(fileRows, ({ itemId }) => itemId);
  const relatedOf = Map.groupBy(relatedRows, ({ itemId }) => itemId);

  return new Map(
    rows.map((row) => [
      row.id,
      async () => ({
        links: {
          topicId: row.topicId,
          digestTopic: row.digestTopic,
          related: relatedOf.get(row.id) ?? [],
        },
        files: itemFilePlan({
          item: {
            ...row,
            postText: await postTextOf(files, row.id, row),
            digest:
              row.summary === null || row.keyPoints === null
                ? null
                : {
                    summary: row.summary,
                    keyPoints: row.keyPoints,
                    tags: (tagsOf.get(row.id) ?? []).map(({ name }) => name),
                  },
            highlights: {
              items: (highlightsOf.get(row.id) ?? []).map(({ exact, status }) => ({
                selector: { exact },
                status,
              })),
            },
            note: { body: row.noteBody },
          },
          keptNodes: () =>
            row.hasThread ? keptNodesOfItem(commentsOf.get(row.id) ?? [], row.threadPublished) : [],
          postTextKey: row.postTextKey,
          storedFiles: filesOf.get(row.id) ?? [],
        }),
      }),
    ]),
  );
}

export type ItemPlanner = (itemId: number) => Promise<PlannedItem | null>;

const PLANS_AT_ONCE = 12;

const SIZED_PLANS_AT_ONCE = 100;

const PLANNED_BYTES = 1024 * 1024;

const COMMENT_BYTES = 256;

export interface SizedItem {
  readonly id: number;
  readonly bytes: number;
}

const PLAN_BYTES = sql<number>`coalesce(octet_length(${items.postText}), 0) + ${STORED_COMMENTS} * ${COMMENT_BYTES}`;

type Group = ReadonlyArray<number>;

function alike(itemIds: ReadonlyArray<number>): ReadonlyArray<Group> {
  return Array.from({ length: Math.ceil(itemIds.length / PLANS_AT_ONCE) }, (_, at) =>
    itemIds.slice(at * PLANS_AT_ONCE, (at + 1) * PLANS_AT_ONCE),
  );
}

function bySize(sized: ReadonlyArray<SizedItem>): ReadonlyArray<Group> {
  const groups: Array<Array<number>> = [];
  let bytes = 0;

  for (const item of sized) {
    const open = groups.at(-1);

    if (
      open === undefined ||
      open.length === SIZED_PLANS_AT_ONCE ||
      bytes + item.bytes > PLANNED_BYTES
    ) {
      groups.push([item.id]);
      bytes = item.bytes;
    } else {
      open.push(item.id);
      bytes += item.bytes;
    }
  }

  return groups;
}

async function planAlone(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  itemId: number,
): Promise<PlannedItem | null> {
  const plans = await readItemPlans(ports, [itemId]);

  return (await plans.get(itemId)?.()) ?? null;
}

function plannerOf(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  groups: ReadonlyArray<Group>,
): ItemPlanner {
  const groupOf = new Map(groups.flatMap((group) => group.map((id) => [id, group] as const)));
  let held: { readonly group: Group; readonly plans: Promise<ItemPlans> } | null = null;
  const asked = new Set<number>();

  return async (itemId) => {
    const group = groupOf.get(itemId);

    if (group === undefined || asked.has(itemId)) return planAlone(ports, itemId);

    asked.add(itemId);

    if (held?.group !== group) held = { group, plans: readItemPlans(ports, group) };

    const { plans } = held;

    try {
      return (await (await plans).get(itemId)?.()) ?? null;
    } catch (error) {
      if (held?.plans === plans) held = null;

      throw error;
    }
  };
}

export function itemPlanner(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  itemIds: ReadonlyArray<number>,
): ItemPlanner {
  return plannerOf(ports, alike(itemIds));
}

export function sizedItemPlanner(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  sized: ReadonlyArray<SizedItem>,
): ItemPlanner {
  return plannerOf(ports, bySize(sized));
}

type ChosenItems = SubqueryWithSelection<{ id: SQL.Aliased<number> }, "chosen">;

interface ChosenPlans {
  readonly itemIds: ReadonlyArray<number>;
  readonly planOf: ItemPlanner;
}

export async function plansOfChosen(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  chosen: ChosenItems,
): Promise<ChosenPlans> {
  const itemId = sql<number>`chosen.${sql.identifier(chosen.id.fieldAlias)}`;
  const sized = await ports.db
    .select({ id: itemId, bytes: sql<number>`coalesce(${PLAN_BYTES}, 0)` })
    .from(chosen)
    .leftJoin(items, eq(items.id, itemId))
    .orderBy(itemId);

  return { itemIds: sized.map(({ id }) => id), planOf: sizedItemPlanner(ports, sized) };
}
