import { z } from "zod";

import { CommentId } from "./comment-id.ts";
import { WholeCount } from "./whole-count.ts";

const RawChildren = z.array(z.unknown());
const Replies = z.object({
  kind: z.literal("Listing"),
  data: z.object({ children: RawChildren }),
});

export const CommentData = z.object({
  id: CommentId,
  author: z.string(),
  body: z.string(),
  parent_id: z.string().toLowerCase(),
  score: z.number().int().nullish(),
  created_utc: z.number().nonnegative(),
  replies: z.union([z.literal(""), Replies]).optional(),
});

const MoreChild = z.object({
  kind: z.literal("more"),
  data: z.object({
    parent_id: z.string().toLowerCase(),
    children: z.array(CommentId).default([]),
  }),
});

export type WireComment = Readonly<Omit<z.output<typeof CommentData>, "replies">>;

export type WireChild =
  | { readonly kind: "t1"; readonly data: WireComment; readonly replies: ReadonlyArray<WireChild> }
  | {
      readonly kind: "more";
      readonly data: { readonly parent_id: string; readonly children: ReadonlyArray<string> };
    };

export function commentChildren(comment: z.ZodType<z.output<typeof CommentData>>) {
  const child = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("t1"), data: comment }),
    MoreChild,
  ]);

  return RawChildren.transform((children, context) => {
    const roots: Array<WireChild> = [];
    const pending = [{ children, into: roots }];

    for (let listing = pending.pop(); listing !== undefined; listing = pending.pop()) {
      for (const raw of listing.children) {
        const parsed = child.safeParse(raw);

        if (!parsed.success) {
          context.addIssue({ code: "custom", message: "Invalid Reddit comment or more stub" });
          return z.NEVER;
        }

        if (parsed.data.kind === "more") {
          listing.into.push(parsed.data);
          continue;
        }

        const { replies, ...data } = parsed.data.data;
        const into: Array<WireChild> = [];

        listing.into.push({ kind: "t1", data, replies: into });
        if (replies !== undefined && replies !== "") {
          pending.push({ children: replies.data.children, into });
        }
      }
    }

    return roots;
  });
}

const Listing = Replies.extend({ data: z.object({ children: commentChildren(CommentData) }) });

const PostUrl = z
  .unknown()
  .optional()
  .transform((value) => z.string().safeParse(value).data ?? null);

export const WirePostSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().trim().min(1),
    author: z.string(),
    subreddit: z.string().min(1),
    selftext: z.string(),
    is_self: z.boolean().nullish(),
    url: PostUrl,
    created_utc: z.number().nonnegative(),
    num_comments: WholeCount.nullish(),
  })
  .readonly();

const PostListing = z
  .object({
    kind: z.literal("Listing"),
    data: z
      .object({
        children: z
          .tuple([z.object({ kind: z.literal("t3"), data: WirePostSchema }).readonly()])
          .readonly(),
      })
      .readonly(),
  })
  .readonly();

export const ThreadJson = z.tuple([PostListing, Listing]);

export type WirePost = z.infer<typeof WirePostSchema>;
