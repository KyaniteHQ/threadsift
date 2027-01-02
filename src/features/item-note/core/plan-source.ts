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
import { storedFilesOfItems } from "../../item/core/media-reads.ts";
import { POST_TEXT_FILE, postTextOrGone } from "../../item/core/post-text.ts";
import {
  NOTED_COMMENT_BYTES,
  STORED_THREAD_COLUMNS,
  notedNodesOfItem,
  notedRowsOfItems,
} from "../../item/core/thread-read.ts";
import { itemFilePlan } from "./item-files.ts";
import type { PlannedItemFiles } from "./item-files.ts";

type PlanPorts = Readonly<Pick<Ports, "db" | "files">>;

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
      digestTopic: DIGEST_VIEW_COLUMNS.digestTopic,
      keyPoints: digests.keyPoints,
      fromComments: digests.fromComments,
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
        commentId: highlights.commentId,
        exact: highlights.exact,
        start: highlights.start,
        status: highlights.status,
        note: highlights.note,
      })
      .from(highlights)
      .where(among(highlights.itemId, itemIds))
      .orderBy(asc(highlights.itemId), asc(highlights.id)),
    notedRowsOfItems(db, itemIds),
    storedFilesOfItems(db, itemIds),
  ] as const);
}

type ItemPlans = ReadonlyMap<number, () => Promise<PlannedItemFiles>>;

async function readItemPlans(
  { db, files }: PlanPorts,
  itemIds: ReadonlyArray<number>,
): Promise<ItemPlans> {
  const [rows, tagRows, highlightRows, commentRows, fileRows] = await plannedReads(db, itemIds);
  const tagsOf = Map.groupBy(tagRows, ({ itemId }) => itemId);
  const highlightsOf = Map.groupBy(highlightRows, ({ itemId }) => itemId);
  const commentsOf = Map.groupBy(commentRows, ({ itemId }) => itemId);
  const filesOf = Map.groupBy(fileRows, ({ itemId }) => itemId);

  return new Map(
    rows.map((row) => [
      row.id,
      async () => {
        const { postText, textGone } = await postTextOrGone(files, row.id, row);

        return itemFilePlan({
          item: {
            ...row,
            postText,
            digest:
              row.keyPoints === null || row.fromComments === null
                ? null
                : { keyPoints: row.keyPoints, fromComments: row.fromComments },
            tags: (tagsOf.get(row.id) ?? []).map(({ name }) => name),
            highlights: highlightsOf.get(row.id) ?? [],
            note: row.noteBody,
          },
          commentNodes: () =>
            row.hasThread
              ? notedNodesOfItem(commentsOf.get(row.id) ?? [], row.threadPublished)
              : [],
          postTextKey: row.postTextKey,
          textGone,
          storedFiles: filesOf.get(row.id) ?? [],
        });
      },
    ]),
  );
}

export type ItemPlanner = (itemId: number) => Promise<PlannedItemFiles | null>;

const PLANS_AT_ONCE = 100;

const PLANNED_BYTES = 1024 * 1024;

interface SizedItem {
  readonly id: number;
  readonly bytes: number;
}

const PLAN_BYTES = sql<number>`coalesce(octet_length(${items.postText}), 0) + ${NOTED_COMMENT_BYTES}`;

type Group = ReadonlyArray<number>;

function bySize(sized: ReadonlyArray<SizedItem>): ReadonlyArray<Group> {
  const groups: Array<Array<number>> = [];
  let bytes = 0;

  for (const item of sized) {
    const open = groups.at(-1);

    if (open === undefined || open.length === PLANS_AT_ONCE || bytes + item.bytes > PLANNED_BYTES) {
      groups.push([item.id]);
      bytes = item.bytes;
    } else {
      open.push(item.id);
      bytes += item.bytes;
    }
  }

  return groups;
}

async function planAlone(ports: PlanPorts, itemId: number): Promise<PlannedItemFiles | null> {
  const plans = await readItemPlans(ports, [itemId]);

  return (await plans.get(itemId)?.()) ?? null;
}

export function itemPlanner(ports: PlanPorts, sized: ReadonlyArray<SizedItem>): ItemPlanner {
  const groups = bySize(sized);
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

type ChosenItems = SubqueryWithSelection<{ id: SQL.Aliased<number> }, "chosen">;

interface ChosenPlans {
  readonly itemIds: ReadonlyArray<number>;
  readonly planOf: ItemPlanner;
}

export async function plansOfChosen(ports: PlanPorts, chosen: ChosenItems): Promise<ChosenPlans> {
  const itemId = sql<number>`chosen.${sql.identifier(chosen.id.fieldAlias)}`;
  const sized = await ports.db
    .select({ id: itemId, bytes: sql<number>`coalesce(${PLAN_BYTES}, 0)` })
    .from(chosen)
    .leftJoin(items, eq(items.id, itemId))
    .orderBy(itemId);

  return { itemIds: sized.map(({ id }) => id), planOf: itemPlanner(ports, sized) };
}
