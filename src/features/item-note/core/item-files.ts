import type { CommentNode } from "../../../core/contract/comment-view.ts";
import type { DigestLines } from "../../../core/contract/digest-schema.ts";
import { exactQuotes } from "../../../core/contract/exact-quotes.ts";
import { itemFileOf, parseFileKey } from "../../../core/contract/file-keys.ts";
import { isRestorableFile } from "../../../core/contract/file-references.ts";
import type { ItemFileKind } from "../../../core/contract/file-references.ts";
import type { ItemDetail } from "../../item/core/item-detail.ts";
import type { ItemNoteInput } from "./item-note.ts";

type NotedItem = Readonly<
  Pick<
    ItemDetail,
    | "id"
    | "source"
    | "kind"
    | "originalUrl"
    | "author"
    | "community"
    | "postedAt"
    | "savedAt"
    | "digestTopic"
    | "shownTitle"
    | "postText"
    | "tags"
  >
> & {
  readonly fetchedAt: number | null;
  readonly digest: DigestLines | null;
  readonly highlights: ReadonlyArray<
    Readonly<{
      commentId: string | null;
      exact: string;
      start: number | null;
      status: string;
      note: string | null;
    }>
  >;
  readonly note: string | null;
};

interface PlannedRead {
  readonly item: NotedItem;
  readonly commentNodes: () => ReadonlyArray<CommentNode>;
  readonly postTextKey: string | null;
  readonly textGone: boolean;
  readonly storedFiles: ReadonlyArray<
    Readonly<{ key: string | null; location: string | null; size: number | null }>
  >;
}

export interface StoredFile {
  readonly key: string;
  readonly location: string | null;
  readonly size: number;
}

export interface ItemFilePlan {
  readonly note: ItemNoteInput;
  readonly postText: Readonly<{ key: string; text: string }> | null;
  readonly goneText: string | null;
  readonly stored: ReadonlyArray<StoredFile>;
}

export type PlannedItemFiles =
  | { readonly kind: "missing"; readonly key: string }
  | { readonly kind: "planned"; readonly plan: ItemFilePlan };

function ownedBy(itemId: number, key: string): boolean {
  return parseFileKey(key)?.itemId === String(itemId);
}

function noteInputOf(
  item: PlannedRead["item"],
  comments: ReadonlyArray<CommentNode>,
  stored: ReadonlyArray<StoredFile>,
): ItemNoteInput {
  const exactQuote = exactQuotes({ ...item, comments });

  return {
    id: item.id,
    source: item.source,
    kind: item.kind,
    url: item.originalUrl,
    author: item.author,
    community: item.community,
    postedAt: item.postedAt,
    savedAt: item.savedAt,
    fetchedAt: item.fetchedAt,
    topic: item.digestTopic,
    tags: item.tags,
    title: item.shownTitle,
    keyPoints: item.digest?.keyPoints ?? [],
    fromComments: item.digest?.fromComments.map(({ text }) => text) ?? [],
    highlights: item.highlights.map(({ commentId, exact, start, status, note }) => ({
      exact: exactQuote(commentId, exact, start),
      note,
      found: status === "attached",
    })),
    note: item.note,
    postText: item.postText,
    comments,
    storedImages: stored.flatMap(({ key }) => (itemFileOf(key)?.kind === "image" ? [key] : [])),
  };
}

export function itemFilePlan({
  item,
  commentNodes,
  postTextKey,
  textGone,
  storedFiles,
}: Readonly<PlannedRead>): PlannedItemFiles {
  const { id, postText } = item;
  const unstorable = (key: string, kind: ItemFileKind) =>
    isRestorableFile(key, kind, String(id)) && parseFileKey(key) === null;
  const textKey = postTextKey !== null && unstorable(postTextKey, "post-text") ? null : postTextKey;

  if (textKey !== null && ((postText === null && !textGone) || !ownedBy(id, textKey))) {
    return { kind: "missing", key: textKey };
  }

  const stored = storedFiles.flatMap(({ key, location, size }) =>
    key === null || size === null || unstorable(key, "image") ? [] : [{ key, location, size }],
  );
  const foreign = stored.find(({ key }) => !ownedBy(id, key));

  if (foreign !== undefined) return { kind: "missing", key: foreign.key };

  return {
    kind: "planned",
    plan: {
      note: noteInputOf(item, commentNodes(), stored),
      postText: textKey === null || postText === null ? null : { key: textKey, text: postText },
      goneText: textGone ? textKey : null,
      stored,
    },
  };
}
