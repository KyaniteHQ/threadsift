import { z } from "zod";

import type { RedditRef } from "../../../core/contract/links.ts";
import { checkedIds, redditAnswerOf, walkArchive } from "../../../core/contract/reddit-tree.ts";
import {
  CommentData,
  commentChildren,
  parseRedditJson,
  WirePostSchema,
} from "../../../core/contract/reddit-wire.ts";
import { refusing } from "../../../core/contract/thread-refusal.ts";
import { DELETED_BODY } from "../../thread/core/comment-filter.ts";
import type { ParsedThread } from "../../thread/core/thread-parse.ts";
import { checkedPost, threadOf } from "./reddit-json.ts";

const ArchiveComment = CommentData.extend({
  _meta: z.object({ was_deleted_later: z.boolean().nullish() }).optional(),
}).transform(({ _meta, ...comment }) =>
  _meta?.was_deleted_later === true
    ? { ...comment, body: DELETED_BODY, author: DELETED_BODY }
    : comment,
);

const NonFinite = z.literal([Infinity, -Infinity]).transform(() => null);

const ArchivePost = z
  .looseObject({
    selftext: z.string().nullish(),
    url: z.union([z.string(), z.unknown().transform(() => null)]).optional(),
    num_comments: z.union([NonFinite, z.unknown()]).optional(),
  })
  .transform(
    (post) => WirePostSchema.safeParse({ ...post, selftext: post.selftext ?? "" }).data ?? null,
  );

const ArchivePosts = z.object({ data: z.tuple([ArchivePost]) });

const ArchiveTree = z.object({ data: commentChildren(ArchiveComment) });

export function parseArchiveThread(
  postText: string,
  treeText: string,
  ref: Readonly<RedditRef>,
): ParsedThread | null {
  const posts = parseRedditJson(ArchivePosts, postText);
  const tree = parseRedditJson(ArchiveTree, treeText);

  if (posts?.success !== true || tree?.success !== true) return null;

  const [post] = posts.data.data;

  if (post === null) return null;

  const read = refusing(() => {
    const { children } = redditAnswerOf(post, tree.data.data, ref.postId);

    checkedPost(post);

    const walked = walkArchive(children, post.id);

    checkedIds(new Set<string>(), walked);

    return threadOf(post, walked, ref);
  });

  return read.kind === "read" ? read.value : null;
}
