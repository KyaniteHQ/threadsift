import { and, asc, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { MAX_ROW_BYTES } from "../../../core/contract/limits.ts";
import {
  RESTORE_SEARCH_BYTES,
  RESTORE_SEARCH_ITEMS,
  RESTORE_SEARCH_ROW_BYTES,
} from "../../../core/contract/restore-contract.ts";
import { SEARCH_PART_KINDS } from "../../../core/contract/search-contract.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import {
  digestOn,
  hasAheadDigest,
  linkedTagNames,
  retitled,
} from "../../../core/digest-state/digest-stored.ts";
import type { JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import {
  digests,
  githubRepos,
  highlights,
  itemRevisions,
  itemTags,
  items,
  notes,
  searchParts,
  tags,
  threadComments,
  topics,
} from "../../../core/schema/schema.ts";
import { itemsUnchanged } from "./item-rows.ts";
import { POST_TEXT_FILE, postTextOf } from "./post-text.ts";
import { partChunks } from "./search-chunks.ts";
import { INDEXED_BODY, readableOf } from "./search-comments.ts";
import { highlightWords } from "./search-highlights.ts";
import { linkBodies } from "./search-link.ts";
import {
  itemPartsDropped,
  jsonPartColumns,
  keyPointsBody,
  partJson,
  repositoryBody,
} from "./search.ts";

function rowBytes(text: Readonly<SQLWrapper>): SQL {
  return sql`coalesce(sum(length(cast(${text} as blob)) + ${RESTORE_SEARCH_ROW_BYTES}), 0)`;
}

function bytesOfItem(): SQL<number> {
  const texts = [
    items.title,
    items.postText,
    digests.title,
    digests.keyPoints,
    digests.fromComments,
    githubRepos.description,
    githubRepos.topics,
    notes.body,
  ].map((text) => sql`coalesce(length(cast(${text} as blob)), 0)`);
  const filed = sql`iif(${items.postTextKey} is null, 0, ${RESTORE_SEARCH_BYTES})`;
  const tagged = sql`(select ${rowBytes(tags.name)} from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${items.id})`;
  const marked = sql`(select ${rowBytes(sql`${highlights.exact} || coalesce(${highlights.note}, '')`)} from ${highlights} where ${highlights.itemId} = ${items.id})`;
  const read = sql`(select ${rowBytes(INDEXED_BODY)} from ${threadComments} where ${readableOf(items.id)})`;

  return sql<number>`(${sql.join([...texts, filed, tagged, marked, read], sql` + `)})`;
}

interface RebuiltPart {
  readonly itemId: number;
  readonly kind: SearchPartKind;
  readonly body: string | null;
  readonly highlightId?: number;
}

type SearchPorts = Pick<JobPorts, "db" | "files">;

async function idsToIndex(db: Database, which: SQL): Promise<ReadonlyArray<number>> {
  const sized = await db
    .select({ id: items.id, bytes: bytesOfItem() })
    .from(items)
    .leftJoin(digests, digestOn("current"))
    .leftJoin(githubRepos, eq(githubRepos.itemId, items.id))
    .leftJoin(notes, eq(notes.itemId, items.id))
    .where(which)
    .orderBy(asc(items.id))
    .limit(RESTORE_SEARCH_ITEMS);
  let held = 0;
  const over = sized.findIndex(({ bytes }, at) => {
    held += bytes;

    return at > 0 && held > RESTORE_SEARCH_BYTES;
  });

  return sized.slice(0, over === -1 ? sized.length : over).map(({ id }) => id);
}

function indexedReads(db: Database, ids: ReadonlyArray<number>) {
  return [
    db
      .select({
        id: items.id,
        revision: itemRevisions.revision,
        link: {
          source: items.source,
          normalizedUrl: items.normalizedUrl,
          originalUrl: items.originalUrl,
          community: items.community,
        },
        title: items.title,
        author: items.author,
        text: { postText: items.postText, ...POST_TEXT_FILE },
        digestTitle: sql<string | null>`${digests.title}`.as("digest_title"),
        lines: { keyPoints: digests.keyPoints, fromComments: digests.fromComments },
        topic: sql<string | null>`${topics.name}`.as("topic_name"),
        tagNames: linkedTagNames(items.id).as("tag_names"),
        repository: { topics: githubRepos.topics, description: githubRepos.description },
        note: notes.body,
        ahead: sql<boolean>`${hasAheadDigest(items.id)}`.mapWith(Boolean).as("ahead"),
      })
      .from(items)
      .innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
      .leftJoin(digests, digestOn("current"))
      .leftJoin(topics, eq(topics.id, items.topicId))
      .leftJoin(githubRepos, eq(githubRepos.itemId, items.id))
      .leftJoin(notes, eq(notes.itemId, items.id))
      .where(among(items.id, ids))
      .orderBy(asc(items.id)),
    db
      .selectDistinct({
        itemId: threadComments.itemId,
        kind: sql<SearchPartKind>`'comment'`.as("part_kind"),
        body: INDEXED_BODY.as("indexed_body"),
      })
      .from(threadComments)
      .where(and(among(threadComments.itemId, ids), readableOf(threadComments.itemId))),
    db
      .select({
        itemId: highlights.itemId,
        kind: sql<SearchPartKind>`'highlight'`.as("part_kind"),
        exact: highlights.exact,
        note: highlights.note,
        highlightId: highlights.id,
      })
      .from(highlights)
      .where(among(highlights.itemId, ids))
      .orderBy(asc(highlights.id)),
  ] as const;
}

type ItemToIndex = Awaited<ReturnType<typeof indexedReads>[0]>[number];

async function ownParts(
  files: JobPorts["files"],
  item: ItemToIndex,
): Promise<ReadonlyArray<RebuiltPart>> {
  const bodies = {
    ...linkBodies(item.link),
    title: item.title,
    author: item.author,
    "post-text": await postTextOf(files, item.id, item.text),
    "digest-title": item.digestTitle,
    "key-points": item.lines === null ? null : keyPointsBody(item.lines),
    topic: item.ahead ? null : item.topic,
    tags: item.ahead ? null : item.tagNames.join("\n"),
    repository: item.repository === null ? null : repositoryBody(item.repository),
    note: item.note,
  };

  return SEARCH_PART_KINDS.flatMap((kind) =>
    kind === "comment" || kind === "highlight"
      ? []
      : [{ itemId: item.id, kind, body: bodies[kind] }],
  );
}

function partInserts(
  db: Database,
  parts: ReadonlyArray<RebuiltPart>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const columns = {
    ...jsonPartColumns(sql`json_extract(part.value, '$.k')`),
    itemId: sql<number>`json_extract(part.value, '$.i')`.as("item_id"),
    highlightId: sql<number | null>`json_extract(part.value, '$.h')`.as("highlight_id"),
  };
  const writes: Array<BatchItem<"sqlite">> = [];
  const rows: Array<string> = [];

  for (const { itemId, kind, body: whole, highlightId } of parts) {
    for (const body of partChunks(kind, whole ?? "")) {
      const row = partJson(body, { i: itemId, k: kind, h: highlightId });

      if (utf8Length(row) <= MAX_ROW_BYTES) rows.push(row);
      else {
        const folded = searchText(body);

        writes.push(db.insert(searchParts).values({ itemId, kind, body, highlightId, folded }));
      }
    }
  }

  return [
    ...writes,
    ...jsonArrays(rows).map((json) =>
      db.insert(searchParts).select(
        db
          .select(columns)
          .from(sql`json_each(${json}) as part`)
          .where(sql`1`),
      ),
    ),
  ];
}

export interface FiledWords {
  readonly id: number;
  readonly title: string | null;
  readonly topic: string | null;
  readonly tags: ReadonlyArray<string>;
}

export function filedPartWrites(
  db: Database,
  filed: ReadonlyArray<FiledWords>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const ids = filed.map(({ id }) => id);
  const retitledIds = retitled(filed).map(({ id }) => id);

  return [
    itemPartsDropped(db, among(items.id, ids), ["topic", "tags"]),
    itemPartsDropped(db, among(items.id, retitledIds), ["digest-title"]),
    ...partInserts(
      db,
      filed.flatMap(({ id: itemId, title, topic, tags: named }) => [
        { itemId, kind: "digest-title", body: title },
        { itemId, kind: "topic", body: topic },
        { itemId, kind: "tags", body: named.join("\n") },
      ]),
    ),
  ];
}

interface SearchRebuilt {
  readonly last: number;
  readonly writes: JobWrites;
  readonly holds: SQL;
}

export async function searchRebuilt(
  { db, files }: Readonly<SearchPorts>,
  which: SQL,
): Promise<SearchRebuilt | null> {
  const ids = await idsToIndex(db, which);
  const last = ids.at(-1);

  if (last === undefined) return null;

  const [rows, comments, marked] = await db.batch(indexedReads(db, ids));
  const own = await Promise.all(rows.map((row) => ownParts(files, row)));
  const noted = marked.map(({ itemId, kind, exact, note, highlightId }) => ({
    itemId,
    kind,
    body: highlightWords({ exact, note }),
    highlightId,
  }));
  const parts = [...own.flat(), ...comments, ...noted];

  return {
    last,
    writes: [
      db.delete(searchParts).where(among(searchParts.itemId, ids)),
      ...partInserts(db, parts),
    ],
    holds: itemsUnchanged(rows),
  };
}
