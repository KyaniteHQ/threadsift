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
import { digestField, digestOn } from "../../../core/kernel/digest-stored.ts";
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
import { rebuiltPartWrites, repositoryText } from "../../item/core/search-rebuild.ts";
import { postTextOf } from "../../thread/core/post-text.ts";
import { keptBodies, keptCommentIds } from "../../thread/core/thread-selection.ts";
import { restoredAttribution } from "./restore-attribution.ts";
import { snapshotted, steppedUnit } from "./restore-unit.ts";

function tagNamesOfItem() {
  return sql<string>`(select coalesce(json_group_array(name), '[]') from (select ${tags.name} as name from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${items.id} order by ${tags.key}))`;
}

function highlightsOfItem() {
  return sql<string>`(select coalesce(json_group_array(exact), '[]') from (select ${highlights.exact} as exact from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.id}))`;
}

function noteOfItem() {
  return sql<
    string | null
  >`(select ${notes.body} from ${notes} where ${notes.itemId} = ${items.id})`;
}

function repositoryOfItem() {
  return sql<
    string | null
  >`(select ${repositoryText()} from ${githubRepos} where ${githubRepos.itemId} = ${items.id})`;
}

function itemsToIndex(db: Database, where: SQL, limit: number) {
  return db
    .select({
      id: items.id,
      title: items.title,
      postText: items.postText,
      postTextKey: items.postTextKey,
      digest: digests.digest,
      digestTitle: digestField("title", digests.digest),
      digestSummary: digestField("summary", digests.digest),
      tagNames: tagNamesOfItem(),
      highlights: highlightsOfItem(),
      note: noteOfItem(),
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
  return sql`exists (select 1 from ${items} where ${items.id} = ${row.id} and ${items.title} is ${row.title} and ${items.postText} is ${row.postText} and ${items.postTextKey} is ${row.postTextKey} and (select ${digests.digest} from ${digests} where ${digestOn("current")}) is ${row.digest} and (select ${digests.generation} from ${digests} where ${digestOn("current")}) is ${row.digestGeneration} and ${tagNamesOfItem()} = ${row.tagNames} and ${repositoryOfItem()} is ${row.repository} and ${highlightsOfItem()} = ${row.highlights} and ${noteOfItem()} is ${row.note} and ${keptCommentIds()} = ${row.comments})`;
}

async function restoredPartWrites(
  ports: JobPorts,
  row: Readonly<ItemToIndex>,
  postText: string | null,
) {
  const { db } = ports;
  const scope = eq(items.id, row.id);

  const comments =
    row.digestGeneration === null
      ? []
      : await keptBodies(db, { itemId: row.id, generation: row.digestGeneration });

  return {
    writes: [
      ...rebuiltPartWrites(db, scope, {
        title: row.title,
        postText,
        digest: { title: row.digestTitle, summary: row.digestSummary },
        tagNames: row.tagNames,
        repository: row.repository,
        comments,
        highlights: row.highlights,
        note: row.note,
      }),
      ...(await restoredAttribution(ports, row.id)),
    ],
    commentBytes: comments.reduce((sum, body) => sum + utf8Length(body), 0),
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
