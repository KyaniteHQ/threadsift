import { and, eq, getTableColumns, isNotNull, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import type { XAttribution } from "../../../core/contract/x-attribution.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  highlights,
  items,
  media,
  searchParts,
  threadComments,
  threads,
  xPosts,
} from "../../../core/kernel/schema.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { reanchoredPost } from "../../item/core/highlight-publish.ts";
import { fetchedPartWrites } from "../../item/core/search.ts";
import { heldOutside } from "./x-passage-highlights.ts";
import type { PassageCut } from "./x-passage.ts";

export function passageReads(db: Database, itemId: number) {
  return [
    db.select().from(xPosts).where(eq(xPosts.itemId, itemId)).orderBy(xPosts.position),
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .where(and(eq(highlights.itemId, itemId), isNull(highlights.commentId)))
      .orderBy(highlights.id),
    db
      .select({ id: media.id, key: media.fileKey })
      .from(media)
      .where(and(eq(media.itemId, itemId), isNotNull(media.fileKey))),
    db
      .select({ generation: threads.generation, profiles: threads.xAttribution })
      .from(threads)
      .where(eq(threads.itemId, itemId)),
    db
      .selectDistinct({ author: threadComments.author })
      .from(threadComments)
      .where(eq(threadComments.itemId, itemId)),
  ] as const;
}

export interface StoredPassage {
  readonly posts: ReadonlyArray<Readonly<typeof xPosts.$inferSelect>>;
  readonly held: ReadonlyArray<Readonly<HighlightRow>>;
  readonly files: ReadonlyArray<Readonly<{ id: number; key: string | null }>>;
  readonly headers: ReadonlyArray<Readonly<{ generation: number; profiles: XAttribution | null }>>;
  readonly commenters: ReadonlyArray<Readonly<{ author: string | null }>>;
}

interface Passage {
  readonly text: string;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly keys: ReadonlyArray<string>;
}

function attributionWrites(
  db: Database,
  itemId: number,
  headers: StoredPassage["headers"],
  authors: Readonly<ReadonlySet<string>>,
) {
  return headers.flatMap(({ generation, profiles }) => {
    const entries = Object.entries(profiles ?? {});
    const kept = entries.filter(([handle]) => authors.has(handle));

    return kept.length === entries.length
      ? []
      : [
          db
            .update(threads)
            .set({ xAttribution: kept.length === 0 ? null : Object.fromEntries(kept) })
            .where(and(eq(threads.itemId, itemId), eq(threads.generation, generation))),
        ];
  });
}

function highlightWrites(
  db: Database,
  itemId: number,
  held: StoredPassage["held"],
  cut: Readonly<PassageCut>,
) {
  if (held.length === 0) return [];

  const { kept, projection } = heldOutside(cut.texts, held);
  const staying = new Set(kept.map(({ id }) => id));
  const doomed = held.filter(({ id }) => !staying.has(id)).map(({ id }) => id);

  return [
    db
      .delete(searchParts)
      .where(and(eq(searchParts.itemId, itemId), among(searchParts.highlightId, doomed))),
    db.delete(highlights).where(and(eq(highlights.itemId, itemId), among(highlights.id, doomed))),
    ...reanchoredPost(db, kept, projection),
  ];
}

function postWrites(db: Database, itemId: number, cut: Readonly<PassageCut>) {
  return [
    db.delete(xPosts).where(and(eq(xPosts.itemId, itemId), among(xPosts.id, cut.removed))),
    db
      .update(xPosts)
      .set({
        start: sql`json_extract(place.value, '$.start')`,
        length: sql`json_extract(place.value, '$.length')`,
      })
      .from(sql`json_each(${JSON.stringify(cut.kept)}) as place`)
      .where(
        sql`${xPosts.itemId} = ${itemId} and ${xPosts.id} = json_extract(place.value, '$.id')`,
      ),
  ];
}

function remainingAuthors(
  { posts, commenters }: Readonly<StoredPassage>,
  cut: Readonly<PassageCut>,
): ReadonlySet<string> {
  const removed = new Set(cut.removed);

  return new Set(
    [...posts.filter(({ id }) => !removed.has(id)), ...commenters].flatMap(({ author }) =>
      author === null ? [] : [author.toLowerCase()],
    ),
  );
}

export function passageWrites(
  db: Database,
  itemId: number,
  before: string,
  cut: Readonly<PassageCut>,
  stored: Readonly<StoredPassage>,
): Passage {
  const text = cut.texts.at(-1) ?? before;
  const item = eq(items.id, itemId);
  const authors = remainingAuthors(stored, cut);
  const pictures = new Set(
    stored.headers.flatMap(({ profiles }) =>
      Object.entries(profiles ?? {}).flatMap(([handle, { picture }]) =>
        authors.has(handle) || picture === null ? [] : [picture],
      ),
    ),
  );
  const withdrawn = stored.files.flatMap(({ id, key }) => {
    const route = key === null ? null : fileRouteOf(key);
    const gone =
      route !== null && (pictures.has(route) || (before.includes(route) && !text.includes(route)));

    return key === null || !gone ? [] : [{ id, key }];
  });

  return {
    text,
    keys: withdrawn.map(({ key }) => key),
    writes: [
      ...postWrites(db, itemId, cut),
      ...highlightWrites(db, itemId, stored.held, cut),
      db.delete(media).where(
        and(
          eq(media.itemId, itemId),
          among(
            media.id,
            withdrawn.map(({ id }) => id),
          ),
        ),
      ),
      ...attributionWrites(db, itemId, stored.headers, authors),
      ...fetchedPartWrites(db, item, { postText: text }),
    ],
  };
}
