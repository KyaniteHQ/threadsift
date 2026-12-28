import type { CommentNode } from "../../../core/contract/comment-view.ts";
import type { ReaderDigest } from "../../../core/contract/digest-schema.ts";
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
  >
> & {
  readonly fetchedAt: number | null;
  readonly digest: Readonly<Pick<ReaderDigest, "summary" | "keyPoints" | "tags">> | null;
  readonly highlights: Readonly<{
    items: ReadonlyArray<Readonly<{ selector: Readonly<{ exact: string }>; status: string }>>;
  }>;
  readonly note: Readonly<{ body: string | null }>;
};

interface PlannedRead {
  readonly item: NotedItem;
  readonly keptNodes: () => ReadonlyArray<CommentNode>;
  readonly postTextKey: string | null;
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
  readonly stored: ReadonlyArray<StoredFile>;
}

export type PlannedItemFiles =
  | { readonly kind: "missing"; readonly key: string }
  | { readonly kind: "planned" | "unstorable"; readonly plan: ItemFilePlan };

function ownedBy(itemId: number, key: string): boolean {
  return parseFileKey(key)?.itemId === String(itemId);
}

function noteInputOf(
  item: PlannedRead["item"],
  comments: ReadonlyArray<CommentNode>,
  stored: ReadonlyArray<StoredFile>,
): ItemNoteInput {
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
    tags: item.digest?.tags ?? [],
    title: item.shownTitle,
    summary: item.digest?.summary ?? null,
    keyPoints: item.digest?.keyPoints ?? [],
    highlights: item.highlights.items.map(({ selector, status }) => ({
      exact: selector.exact,
      found: status === "attached",
    })),
    note: item.note.body,
    postText: item.postText,
    comments,
    storedImages: stored.flatMap(({ key }) => (itemFileOf(key)?.kind === "image" ? [key] : [])),
  };
}

export function itemFilePlan({
  item,
  keptNodes,
  postTextKey,
  storedFiles,
}: Readonly<PlannedRead>): PlannedItemFiles {
  const { id, postText } = item;
  const unstorable = (key: string, kind: ItemFileKind) =>
    isRestorableFile(key, kind, String(id)) && parseFileKey(key) === null;
  const textKey = postTextKey !== null && unstorable(postTextKey, "post-text") ? null : postTextKey;

  if (textKey !== null && (postText === null || !ownedBy(id, textKey))) {
    return { kind: "missing", key: textKey };
  }

  const listed = storedFiles.flatMap(({ key, location, size }) =>
    key === null || size === null ? [] : [{ key, location, size }],
  );
  const stored = listed.filter(({ key }) => !unstorable(key, "image"));
  const foreign = stored.find(({ key }) => !ownedBy(id, key));

  if (foreign !== undefined) return { kind: "missing", key: foreign.key };

  return {
    kind: textKey === postTextKey && stored.length === listed.length ? "planned" : "unstorable",
    plan: {
      note: noteInputOf(item, keptNodes(), stored),
      postText: textKey === null || postText === null ? null : { key: textKey, text: postText },
      stored,
    },
  };
}
