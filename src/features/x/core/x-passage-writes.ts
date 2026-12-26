import type { BatchItem } from "drizzle-orm/batch";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import { PHOTO_NOT_SAVED } from "../../../core/contract/x-images.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { xPosts } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { leftOutWithdrawn, passageWithdrawn } from "../../item/core/content-withdraw.ts";
import type { AuthorsShown } from "../../item/core/content-withdraw.ts";
import { postTitle } from "./x-joined-post.ts";
import { heldOutside } from "./x-passage-highlights.ts";
import { passageCut } from "./x-passage.ts";
import type { PassageCut } from "./x-passage.ts";

const QUOTE_MARKS = /^[> ]+/u;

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

  const staying = new Set(outside.kept.map(({ id }) => id));

  return { ...outside, lost: held.filter(({ id }) => !staying.has(id)).map(({ id }) => id) };
}

function unsavedPhotos(
  files: StoredPassage["files"],
  parts: PassageCut["parts"],
): ReadonlySet<number> {
  const failed = files.flatMap(({ id, key }) => (key === null ? [id] : []));
  const marksIn = (count: (text: string) => number) =>
    parts.flatMap(({ kind, text }) => Array.from({ length: count(text) }, () => kind === "cut"));
  const lines = marksIn(
    (text) =>
      text.split("\n").filter((line) => line.replace(QUOTE_MARKS, "") === PHOTO_NOT_SAVED).length,
  );
  const anywhere = marksIn((text) => text.split(PHOTO_NOT_SAVED).length - 1);
  const matching = [lines, anywhere].find((marks) => marks.length === failed.length);

  if (matching !== undefined) return new Set(failed.filter((_id, at) => matching[at] === true));

  return new Set(anywhere.includes(true) ? failed : []);
}

function withdrawnPhotos(
  files: StoredPassage["files"],
  before: string,
  { text, parts }: Readonly<PassageCut>,
): StoredPassage["files"] {
  const unsaved = unsavedPhotos(files, parts);

  return files.filter(({ id, key }) => {
    if (key === null) return unsaved.has(id);

    const route = fileRouteOf(key);

    return route !== null && before.includes(route) && !text.includes(route);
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

  if (cut === null) return null;

  const { text } = cut;
  const { lost, kept, projection } = highlightsAfter(stored.held, cut);
  const root = stored.posts.find(({ role }) => role === "post");
  const title = root === undefined ? null : postTitle(text, root.author);
  const photos = withdrawnPhotos(stored.files, before, cut);
  const passage = passageWithdrawn(
    db,
    itemId,
    { postText: text, title, projection, posts: cut, highlights: { lost, kept }, photos },
    stored.shown,
  );

  return { ...passage, fetched: { postText: text, title }, removed: cut.removed.length };
}

export function passageWrites(
  db: Database,
  itemId: number,
  before: string | null,
  { gone, leftOut }: Readonly<{ gone: ReadonlySet<string>; leftOut: ReadonlyArray<string> }>,
  stored: Readonly<StoredPassage>,
): Passage | null {
  if (gone.size === 0) {
    return {
      fetched: null,
      removed: 0,
      keys: [],
      writes: leftOutWithdrawn(db, itemId, {
        ids: leftOut,
        held: stored.held,
        postText: before,
      }),
    };
  }

  return before === null ? null : cutWrites(db, itemId, before, gone, stored);
}
