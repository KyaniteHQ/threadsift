import { asc, eq, gt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import {
  ItemsCursorSchema,
  RESTORE_INDEX_BYTES,
  RESTORE_INDEX_ITEMS,
  entering,
} from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digestOn } from "../../../core/kernel/digest-stored.ts";
import type { JobPorts, JobWrites, SettledOutcome } from "../../../core/kernel/job-outcome.ts";
import {
  digests,
  githubRepos,
  highlights,
  itemTags,
  items,
  notes,
  tags,
} from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { rebuiltPartWrites } from "../../item/core/search-rebuild.ts";
import { postTextOf } from "../../thread/core/post-text.ts";
import { keptBodies, keptCommentIds } from "../../thread/core/thread-selection.ts";
import { restoredAttribution } from "./restore-attribution.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";

function tagsOfItem() {
  return sql<string>`(select json_array(count(*), coalesce(sum(${tags.id} & 16777215), 0), coalesce(sum(${tags.id} >> 24), 0), coalesce(sum(length(cast(${tags.name} as blob))), 0)) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${items.id})`;
}

async function tagNamesOf(db: Database, itemId: number): Promise<ReadonlyArray<string>> {
  const rows = await db
    .select({ name: tags.name })
    .from(itemTags)
    .innerJoin(tags, eq(tags.id, itemTags.tagId))
    .where(eq(itemTags.itemId, itemId))
    .orderBy(asc(tags.key));

  return rows.map(({ name }) => name);
}

function extrasOfItem() {
  return sql<string>`json_array((select count(*) from ${highlights} where ${highlights.itemId} = ${items.id}), (select coalesce(max(${highlights.id}), 0) from ${highlights} where ${highlights.itemId} = ${items.id}), (select coalesce(sum(length(cast(${highlights.exact} as blob))), 0) from ${highlights} where ${highlights.itemId} = ${items.id}), (select ${notes.body} from ${notes} where ${notes.itemId} = ${items.id}))`;
}

function repositoryOfItem() {
  return sql<
    string | null
  >`(select json_array(${githubRepos.description}, json(${githubRepos.topics})) from ${githubRepos} where ${githubRepos.itemId} = ${items.id})`;
}

async function highlightTexts(db: Database, itemId: number): Promise<ReadonlyArray<string>> {
  const rows = await db
    .select({ exact: highlights.exact })
    .from(highlights)
    .where(eq(highlights.itemId, itemId))
    .orderBy(asc(highlights.id));

  return rows.map(({ exact }) => exact);
}

function itemsToIndex(db: Database, where: SQL, limit: number) {
  return db
    .select({
      id: items.id,
      title: items.title,
      postText: items.postText,
      postTextKey: items.postTextKey,
      digest: sql<number | null>`${digests.id}`,
      digestTitle: digests.title,
      digestSummary: digests.summary,
      tags: tagsOfItem(),
      extras: extrasOfItem(),
      repository: repositoryOfItem(),
      digestGeneration: digests.generation,
      comments: keptCommentIds(),
    })
    .from(items)
    .leftJoin(digests, digestOn("current"))
    .where(where)
    .orderBy(asc(items.id))
    .limit(limit);
}

type ItemToIndex = Awaited<ReturnType<typeof itemsToIndex>>[number];

function snapshotHolds(row: Readonly<ItemToIndex>) {
  return sql`exists (select 1 from ${items} where ${items.id} = ${row.id} and ${items.title} is ${row.title} and ${items.postText} is ${row.postText} and ${items.postTextKey} is ${row.postTextKey} and (select ${digests.id} from ${digests} where ${digestOn("current")}) is ${row.digest} and (select ${digests.generation} from ${digests} where ${digestOn("current")}) is ${row.digestGeneration} and ${tagsOfItem()} = ${row.tags} and ${repositoryOfItem()} is ${row.repository} and ${extrasOfItem()} = ${row.extras} and ${keptCommentIds()} = ${row.comments})`;
}

async function restoredPartWrites(
  ports: JobPorts,
  row: Readonly<ItemToIndex>,
  postText: string | null,
) {
  const { db } = ports;
  const scope = eq(items.id, row.id);

  const [comments, exacts, tagNames, attribution] = await Promise.all([
    row.digestGeneration === null
      ? []
      : keptBodies(db, { itemId: row.id, generation: row.digestGeneration }),
    highlightTexts(db, row.id),
    tagNamesOf(db, row.id),
    restoredAttribution(ports, row.id),
  ]);

  return {
    writes: [
      ...rebuiltPartWrites(db, scope, {
        title: row.title,
        postText,
        digest:
          row.digestTitle === null || row.digestSummary === null
            ? null
            : { title: row.digestTitle, summary: row.digestSummary },
        tagNames,
        repository: row.repository,
        extras: row.extras,
        comments,
        highlights: exacts,
      }),
      ...attribution,
    ],
    commentBytes: [...comments, ...exacts, ...tagNames].reduce(
      (sum, body) => sum + utf8Length(body),
      0,
    ),
  };
}

export async function searchUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
): Promise<SettledOutcome> {
  const { db, files } = ports;
  const { after } = ItemsCursorSchema.parse(JSON.parse(run.cursor));
  const rows = await itemsToIndex(db, gt(items.id, after), RESTORE_INDEX_ITEMS);

  if (rows.length === 0) {
    return steppedUnit(db, run, entering("highlights"));
  }

  const writes: Array<JobWrites[number]> = [];
  const holds = [];
  let last = after;
  let held = 0;

  for (const row of rows) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the loop stops at RESTORE_INDEX_BYTES of text and Kept comments, so Items are read one after another.
    const text = row.postTextKey === null ? row.postText : await postTextOf(files, row.id, row);
    // oxlint-disable-next-line eslint/no-await-in-loop -- the Kept comments of one Item are read after its text, inside the same byte budget.
    const parts = await restoredPartWrites(ports, row, text);

    writes.push(...parts.writes);

    holds.push(snapshotHolds(row));

    last = row.id;
    held += utf8Length(text ?? "") + parts.commentBytes;

    if (held >= RESTORE_INDEX_BYTES) break;
  }

  return snapshotted(
    ports,
    run,
    steppedUnit(db, run, { cursor: JSON.stringify({ after: last }) }, writes),
    holds,
    (current) => searchUnit(ports, current),
  );
}
