import { asc, eq, gt, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import {
  ItemsCursorSchema,
  RESTORE_SEARCH_BYTES,
  RESTORE_SEARCH_ITEMS,
  RESTORE_SEARCH_ROW_BYTES,
  entering,
} from "../../../core/contract/restore-contract.ts";
import { currentDigestGeneration, digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { JobPorts, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import {
  digests,
  githubRepos,
  highlights,
  itemTags,
  items,
  notes,
  tags,
  threadComments,
} from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { rebuiltPartWrites } from "../../item/core/search-rebuild.ts";
import type { RebuiltParts } from "../../item/core/search-rebuild.ts";
import { POST_TEXT_FILE, postTextOf } from "../../thread/core/post-text.ts";
import { keptBodiesOfItems, keptCommentIds } from "../../thread/core/thread-selection.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";

function tagsOfItem() {
  return sql<string>`(select json_array(count(*), coalesce(sum(${tags.id} & 16777215), 0), coalesce(sum(${tags.id} >> 24), 0), coalesce(sum(length(cast(${tags.name} as blob))), 0)) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${items.id})`;
}

function tagNamesOf(db: Database, ids: ReadonlyArray<number>) {
  return db
    .select({ itemId: itemTags.itemId, name: tags.name })
    .from(itemTags)
    .innerJoin(tags, eq(tags.id, itemTags.tagId))
    .where(among(itemTags.itemId, ids))
    .orderBy(asc(itemTags.itemId), asc(tags.key));
}

function extrasOfItem() {
  return sql<string>`json_array((select count(*) from ${highlights} where ${highlights.itemId} = ${items.id}), (select coalesce(max(${highlights.id}), 0) from ${highlights} where ${highlights.itemId} = ${items.id}), (select coalesce(sum(length(cast(${highlights.exact} as blob))), 0) from ${highlights} where ${highlights.itemId} = ${items.id}), (select ${notes.body} from ${notes} where ${notes.itemId} = ${items.id}))`;
}

function repositoryOfItem() {
  return sql<
    string | null
  >`(select json_array(${githubRepos.description}, json(${githubRepos.topics})) from ${githubRepos} where ${githubRepos.itemId} = ${items.id})`;
}

function highlightTexts(db: Database, ids: ReadonlyArray<number>) {
  return db
    .select({ itemId: highlights.itemId, id: highlights.id, exact: highlights.exact })
    .from(highlights)
    .where(among(highlights.itemId, ids))
    .orderBy(asc(highlights.id));
}

function bytesOf(text: Readonly<SQLWrapper>): SQL {
  return sql`coalesce(length(cast(${text} as blob)), 0)`;
}

function rowBytes(text: Readonly<SQLWrapper>): SQL {
  return sql`coalesce(sum(${bytesOf(text)} + ${RESTORE_SEARCH_ROW_BYTES}), 0)`;
}

function bytesOfItem(): SQL<number> {
  const texts = [
    items.title,
    items.postText,
    digests.title,
    digests.summary,
    repositoryOfItem(),
    extrasOfItem(),
    keptCommentIds(),
  ].map((text) => bytesOf(text));
  const filed = sql`iif(${items.postTextKey} is null, 0, ${RESTORE_SEARCH_BYTES})`;
  const tagged = sql`(select ${rowBytes(tags.name)} from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${items.id})`;
  const marked = sql`(select ${rowBytes(highlights.exact)} from ${highlights} where ${highlights.itemId} = ${items.id})`;
  const kept = sql`(select ${rowBytes(threadComments.body)} from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = ${currentDigestGeneration(items.id)} and ${threadComments.kept} = 1)`;

  return sql<number>`(${sql.join([...texts, filed, tagged, marked, kept], sql` + `)})`;
}

async function idsToIndex(db: Database, after: number): Promise<ReadonlyArray<number>> {
  const sized = await db
    .select({ id: items.id, bytes: bytesOfItem() })
    .from(items)
    .leftJoin(digests, digestOn("current"))
    .where(gt(items.id, after))
    .orderBy(asc(items.id))
    .limit(RESTORE_SEARCH_ITEMS);
  let held = 0;
  const over = sized.findIndex(({ bytes }, at) => {
    held += bytes;

    return at > 0 && held > RESTORE_SEARCH_BYTES;
  });

  return sized.slice(0, over === -1 ? sized.length : over).map(({ id }) => id);
}

function itemsToIndex(db: Database, ids: ReadonlyArray<number>) {
  return db
    .select({
      id: items.id,
      title: items.title,
      postText: items.postText,
      ...POST_TEXT_FILE,
      digest: sql<number | null>`${digests.id}`.as("digest"),
      digestTitle: sql<string | null>`${digests.title}`.as("digest_title"),
      digestSummary: sql<string | null>`${digests.summary}`.as("digest_summary"),
      tags: tagsOfItem().as("tag_names"),
      extras: extrasOfItem().as("extras"),
      repository: repositoryOfItem().as("repository"),
      digestGeneration: sql<number | null>`${digests.generation}`.as("digest_generation"),
      comments: keptCommentIds().as("comments"),
    })
    .from(items)
    .leftJoin(digests, digestOn("current"))
    .where(among(items.id, ids))
    .orderBy(asc(items.id));
}

type ItemToIndex = Awaited<ReturnType<typeof itemsToIndex>>[number];

function snapshotHolds(row: Readonly<ItemToIndex>) {
  return sql`exists (select 1 from ${items} where ${items.id} = ${row.id} and ${items.title} is ${row.title} and ${items.postText} is ${row.postText} and ${items.postTextKey} is ${row.postTextKey} and (select ${digests.id} from ${digests} where ${digestOn("current")}) is ${row.digest} and (select ${digests.generation} from ${digests} where ${digestOn("current")}) is ${row.digestGeneration} and ${tagsOfItem()} = ${row.tags} and ${repositoryOfItem()} is ${row.repository} and ${extrasOfItem()} = ${row.extras} and ${keptCommentIds()} = ${row.comments})`;
}

async function readItems(ports: JobPorts, ids: ReadonlyArray<number>) {
  const { db, files } = ports;
  const [rows, commentRows, highlightRows, tagRows] = await db.batch([
    itemsToIndex(db, ids),
    keptBodiesOfItems(db, ids),
    highlightTexts(db, ids),
    tagNamesOf(db, ids),
  ]);
  const commentsOf = Map.groupBy(commentRows, ({ itemId }) => itemId);
  const highlightsOf = Map.groupBy(highlightRows, ({ itemId }) => itemId);
  const tagsOf = Map.groupBy(tagRows, ({ itemId }) => itemId);
  const rebuilt = await Promise.all(
    rows.map(async (row): Promise<RebuiltParts> => ({
      itemId: row.id,
      title: row.title,
      postText: await postTextOf(files, row.id, row),
      digest:
        row.digestTitle === null || row.digestSummary === null
          ? null
          : { title: row.digestTitle, summary: row.digestSummary },
      tagNames: (tagsOf.get(row.id) ?? []).map(({ name }) => name),
      repository: row.repository,
      extras: row.extras,
      comments: (commentsOf.get(row.id) ?? []).map(({ body }) => body),
      highlights: highlightsOf.get(row.id) ?? [],
    })),
  );

  return { rebuilt, holds: rows.map((row) => snapshotHolds(row)) };
}

export async function searchUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
): Promise<SettledOutcome> {
  const { db } = ports;
  const { after } = ItemsCursorSchema.parse(JSON.parse(run.cursor));
  const ids = await idsToIndex(db, after);
  const last = ids.at(-1);

  if (last === undefined) {
    return steppedUnit(db, run, entering("highlights"));
  }

  const { rebuilt, holds } = await readItems(ports, ids);

  return snapshotted(
    ports,
    run,
    steppedUnit(
      db,
      run,
      { cursor: JSON.stringify({ after: last }) },
      rebuiltPartWrites(db, rebuilt),
    ),
    holds,
    (current) => searchUnit(ports, current),
  );
}
