import { and, desc, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import type { DigestId } from "../../../core/contract/digest-schema.ts";
import {
  digestOn,
  digestsRetitled,
  hasAheadDigest,
  retitled,
  tagIdsInOrder,
} from "../../../core/digest-state/digest-stored.ts";
import { tidyingRecorded } from "../../../core/digest-state/tidying-rows.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digests, itemRevisions, items, tags, topics } from "../../../core/schema/schema.ts";
import { itemsTouched, itemsUnchanged } from "../../item/core/item-rows.ts";
import { filedPartWrites } from "../../item/core/search-rebuilt.ts";
import type { FiledWords } from "../../item/core/search-rebuilt.ts";
import {
  carriesRespelled,
  filingWrites,
  respellingWrites,
  spelledAsStored,
} from "./catalog-names.ts";
import type { Respelled } from "./catalog-names.ts";

export const TagIds = z.array(z.number().int().positive()).readonly();

export function filingReads(db: Database, which: SQL = sql`1`) {
  return [
    db
      .select({
        id: items.id,
        revision: itemRevisions.revision,
        digest: sql<DigestId | null>`${digests.id}`.as("digest_id"),
        title: digests.title,
        topicId: items.topicId,
        tagIds: tagIdsInOrder(items.id)
          .mapWith((ids: string) => TagIds.parse(JSON.parse(ids)))
          .as("tag_ids"),
      })
      .from(items)
      .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
      .leftJoin(digests, digestOn("stored"))
      .where(and(not(hasAheadDigest(items.id)), which))
      .orderBy(desc(items.savedAt), desc(items.id)),
    db.select({ id: topics.id, name: topics.name }).from(topics),
    db.select({ id: tags.id, name: tags.name }).from(tags),
  ] as const;
}

export async function respellingRead(db: Database, respelled: Respelled): Promise<Respelling> {
  const [carriers, topicRows, tagRows] = await db.batch(
    filingReads(db, carriesRespelled(respelled)),
  );
  const names = { topics: namesById(topicRows), tags: namesById(tagRows) };

  return { respelled, carriers, names: namesAfter(names, respelled) };
}

export type ReadItem = Awaited<ReturnType<typeof filingReads>[0]>[number];

export function namesById(
  rows: ReadonlyArray<Readonly<{ id: number; name: string }>>,
): ReadonlyMap<number, string> {
  return new Map(rows.map(({ id, name }) => [id, name]));
}

export type Names = Readonly<Record<"topics" | "tags", ReadonlyMap<number, string>>>;

function withSpellings(names: ReadonlyMap<number, string>, respelled: Respelled["topics"]) {
  return new Map([...names, ...Array.from(respelled, ([id, { to }]) => [id, to] as const)]);
}

export function namesAfter(names: Names, respelled: Respelled): Names {
  return {
    topics: withSpellings(names.topics, respelled.topics),
    tags: withSpellings(names.tags, respelled.tags),
  };
}

export function namedWords(
  { topicId, tagIds }: Readonly<Pick<ReadItem, "topicId" | "tagIds">>,
  names: Names,
) {
  return {
    topic: topicId === null ? null : (names.topics.get(topicId) ?? null),
    tags: tagIds.flatMap((id) => names.tags.get(id) ?? []),
  };
}

interface Respelling {
  readonly respelled: Respelled;
  readonly carriers: ReadonlyArray<ReadItem>;
  readonly names: Names;
}

const NOT_RESPELLED = {
  holds: [],
  others: [],
  writes: [],
  oldNames: { topics: [], tags: [] },
} as const;

function allCarriersRead(respelled: Respelled, carriers: ReadonlyArray<ReadItem>): SQL {
  const ids = carriers.map(({ id }) => id);

  return sql`not exists (select 1 from ${items} where ${carriesRespelled(respelled)} and not ${hasAheadDigest(items.id)} and not ${among(items.id, ids)})`;
}

function respelling(
  db: Database,
  { respelled, carriers, names }: Respelling,
  rows: ReadonlyArray<FiledWords>,
) {
  const filedIds = new Set(rows.map(({ id }) => id));

  return {
    holds: [itemsUnchanged(carriers), allCarriersRead(respelled, carriers)],
    others: carriers.flatMap((item) =>
      filedIds.has(item.id) ? [] : { id: item.id, title: null, ...namedWords(item, names) },
    ),
    writes: [...respellingWrites(db, respelled), itemsTouched(db, carriesRespelled(respelled))],
    oldNames: {
      topics: Array.from(respelled.topics.values(), ({ from }) => from),
      tags: Array.from(respelled.tags.values(), ({ from }) => from),
    },
  };
}

export function filed(
  db: Database,
  read: ReadonlyArray<ReadItem>,
  rows: ReadonlyArray<FiledWords>,
  spelling: Respelling | null = null,
) {
  const changed = new Set(rows.map(({ id }) => id));
  const { holds, others, writes, oldNames } =
    spelling === null ? NOT_RESPELLED : respelling(db, spelling, rows);
  const indexed = [...rows, ...others];
  const topicNames = [...oldNames.topics, ...indexed.flatMap(({ topic }) => topic ?? [])];
  const tagNames = [...oldNames.tags, ...indexed.flatMap((row) => row.tags)];
  const titles = jsonArrays(retitled(rows).map((row) => JSON.stringify(row)));

  return {
    holds: sql.join(
      [
        itemsUnchanged(read.filter(({ id }) => changed.has(id))),
        spelledAsStored(topics, topicNames),
        spelledAsStored(tags, tagNames),
        ...holds,
      ],
      sql` and `,
    ),
    writes: [
      ...filingWrites(db, rows),
      ...writes,
      ...titles.map((list) => digestsRetitled(db, list)),
      ...filedPartWrites(db, indexed),
      wokenBotWaits(db, { moved: { kind: "library" }, now: Date.now() }),
    ],
  };
}

export function tidyingStored(
  db: Database,
  read: ReadonlyArray<ReadItem>,
  recorded: Parameters<typeof tidyingRecorded>[1] & Readonly<{ rows: ReadonlyArray<FiledWords> }>,
  spelling: Respelling | null = null,
) {
  const { holds, writes } = filed(db, read, recorded.rows, spelling);

  return { holds, writes: [...tidyingRecorded(db, recorded), ...writes] };
}
