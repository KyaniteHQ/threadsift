import { asc, eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import {
  DIGEST_VIEW_COLUMNS,
  ITEM_TAG_ORDER,
  digestOn,
} from "../../../core/kernel/digest-stored.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { digests, highlights, itemTags, items, notes, tags } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { storedFilesOfItems } from "../../media/core/media-reads.ts";
import { POST_TEXT_FILE, postTextOf } from "../../thread/core/post-text.ts";
import {
  STORED_THREAD_COLUMNS,
  keptNodesOfItem,
  keptRowsOfItems,
} from "../../thread/core/thread-read.ts";
import { planReads } from "./detail-reads.ts";
import { readDetail } from "./item-detail.ts";
import { itemFilePlan } from "./item-files.ts";
import type { PlannedItemFiles } from "./item-files.ts";

async function readPlanSource(ports: Readonly<Pick<Ports, "db" | "files">>, id: number) {
  const detail = await readDetail(ports, id, planReads);

  if (detail === undefined) return detail;

  const {
    item,
    row,
    keptNodes,
    extra: [storedFiles],
  } = detail;

  return { item, keptNodes, postTextKey: row.postTextKey, storedFiles, topicId: row.topicId };
}

export async function readPlannedItem(ports: Readonly<Pick<Ports, "db" | "files">>, id: number) {
  const read = await readPlanSource(ports, id);

  return read === undefined ? null : { read, planned: itemFilePlan(read) };
}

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
  ] as const);
}

type ItemPlans = ReadonlyMap<number, () => Promise<PlannedItemFiles>>;

export async function readItemPlans(
  { db, files }: Readonly<Pick<Ports, "db" | "files">>,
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
      async () =>
        itemFilePlan({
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
    ]),
  );
}
