import { and, eq, getTableColumns, isNotNull, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlights, items, media, xPosts } from "../../../core/kernel/schema.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import { reanchoredPost } from "../../item/core/highlight-publish.ts";
import { highlightsDropped } from "../../item/core/highlight-removal.ts";
import { fetchedPartWrites } from "../../item/core/search.ts";
import { mediaDropped } from "../../media/core/media-removal.ts";
import { xPostsCut } from "../../thread/core/thread-removal.ts";
import { authorWithdrawal } from "./x-author-withdraw.ts";
import type { AuthorsShown } from "./x-author-withdraw.ts";
import { postTitle } from "./x-joined-post.ts";
import { heldOutside } from "./x-passage-highlights.ts";
import { passageCut } from "./x-passage.ts";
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
  ] as const;
}

interface StoredPassage {
  readonly posts: ReadonlyArray<Readonly<typeof xPosts.$inferSelect>>;
  readonly held: ReadonlyArray<Readonly<HighlightRow>>;
  readonly files: ReadonlyArray<Readonly<{ id: number; key: string | null }>>;
  readonly shown: Readonly<AuthorsShown>;
}

interface Passage {
  readonly fetched: Readonly<{ postText: string; title: string | null }> | null;
  readonly removed: number;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
  readonly keys: ReadonlyArray<string>;
}

function highlightWrites(
  db: Database,
  itemId: number,
  held: StoredPassage["held"],
  cut: Readonly<PassageCut>,
) {
  if (held.length === 0) return [];

  const outside = heldOutside(cut, held);

  if (outside === null) return null;

  const { kept, projection } = outside;
  const staying = new Set(kept.map(({ id }) => id));
  const doomed = held.filter(({ id }) => !staying.has(id)).map(({ id }) => id);

  return [...highlightsDropped(db, itemId, doomed), ...reanchoredPost(db, kept, projection)];
}

function withdrawnPhotos(
  files: StoredPassage["files"],
  { before, text }: Readonly<{ before: string; text: string }>,
) {
  return files.flatMap(({ id, key }) => {
    const route = key === null ? null : fileRouteOf(key);

    return key === null || route === null || !before.includes(route) || text.includes(route)
      ? []
      : [{ id, key }];
  });
}

function cutWrites(
  db: Database,
  itemId: number,
  before: string,
  gone: Readonly<ReadonlySet<string>>,
  stored: Readonly<StoredPassage>,
): Passage | null {
  const cut = passageCut(before, stored.posts, gone);
  const marks = cut === null ? null : highlightWrites(db, itemId, stored.held, cut);

  if (cut === null || marks === null) return null;

  const { text } = cut;
  const root = stored.posts.find(({ role }) => role === "post");
  const title = root === undefined ? null : postTitle(text, root.author);
  const item = eq(items.id, itemId);
  const photos = withdrawnPhotos(stored.files, { before, text });
  const authors = authorWithdrawal(db, itemId, stored.shown, {
    ids: new Set(cut.removed),
    olderThreads: true,
  });

  return {
    fetched: { postText: text, title },
    removed: cut.removed.length,
    keys: [...photos.map(({ key }) => key), ...authors.keys],
    writes: [
      ...xPostsCut(db, itemId, cut),
      ...marks,
      ...authors.writes,
      mediaDropped(
        db,
        itemId,
        photos.map(({ id }) => id),
      ),
      ...fetchedPartWrites(db, item, { title, postText: text }),
    ],
  };
}

export function passageWrites(
  db: Database,
  itemId: number,
  before: string | null,
  gone: Readonly<ReadonlySet<string>>,
  stored: Readonly<StoredPassage>,
): Passage | null {
  if (gone.size === 0) {
    const lost = stored.held.filter(({ start }) => start === null).map(({ id }) => id);

    return { fetched: null, removed: 0, keys: [], writes: highlightsDropped(db, itemId, lost) };
  }

  return before === null ? null : cutWrites(db, itemId, before, gone, stored);
}
