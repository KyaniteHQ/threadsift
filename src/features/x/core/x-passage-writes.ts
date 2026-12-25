import { and, eq, getTableColumns, isNotNull, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlights, media, xPosts } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { postTextCut } from "../../item/core/item-withdrawal.ts";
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

function highlightsAfter(held: StoredPassage["held"], cut: Readonly<PassageCut>) {
  if (held.length === 0) return { lost: [], kept: [], projection: "" };

  const outside = heldOutside(cut, held);

  if (outside === null) return null;

  const staying = new Set(outside.kept.map(({ id }) => id));

  return { ...outside, lost: held.filter(({ id }) => !staying.has(id)).map(({ id }) => id) };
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
  const marks = cut === null ? null : highlightsAfter(stored.held, cut);

  if (cut === null || marks === null) return null;

  const { text } = cut;
  const { lost, kept, projection } = marks;
  const root = stored.posts.find(({ role }) => role === "post");
  const title = root === undefined ? null : postTitle(text, root.author);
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
      ...postTextCut(db, itemId, { lost, cut: { kept, projection, title, postText: text } }),
      ...authors.writes,
      mediaDropped(
        db,
        itemId,
        photos.map(({ id }) => id),
      ),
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

    return {
      fetched: null,
      removed: 0,
      keys: [],
      writes: postTextCut(db, itemId, { lost, cut: null }),
    };
  }

  return before === null ? null : cutWrites(db, itemId, before, gone, stored);
}
