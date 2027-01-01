import { z } from "zod";

import { CommentId } from "./comment-id.ts";
import {
  DIGEST_FROM_COMMENTS_MAX,
  DIGEST_KEY_POINTS_MAX,
  DIGEST_LINE_CHARACTERS_MAX,
  READABLE_TEXT,
} from "./digest-text.ts";
import { WholeCount } from "./whole-count.ts";

const KEPT_COMMENTS_MAX = 2000;

const ACCEPTED_POINTS_MAX = 12;

const ACCEPTED_POINT_MAX = 1200;

export const KeyPointsSchema = z
  .array(z.string().trim().min(1).max(ACCEPTED_POINT_MAX))
  .max(ACCEPTED_POINTS_MAX)
  .readonly();

export const FromCommentsSchema = z
  .array(z.object({ comment: CommentId, text: z.string().trim().min(1) }).readonly())
  .max(DIGEST_FROM_COMMENTS_MAX)
  .readonly();

export type FromComment = z.infer<typeof FromCommentsSchema>[number];

export const SuppliedCommentIdsSchema = z.array(CommentId).max(KEPT_COMMENTS_MAX).readonly();

export const SuppliedDigestSchema = z.object({
  ...READABLE_TEXT,
  keyPoints: KeyPointsSchema.describe(
    `The Item keeps ${String(DIGEST_KEY_POINTS_MAX)} at most. It drops a point longer than ${String(DIGEST_LINE_CHARACTERS_MAX)} characters, and the last ones when together they are as long as its text.`,
  ),
  keptComments: SuppliedCommentIdsSchema.optional().describe(
    "The ids of the Kept comments. The Item shows only these, so without this list it shows no comment. An id that the thread does not hold is ignored.",
  ),
});

export type SuppliedDigest = z.infer<typeof SuppliedDigestSchema>;

export const ModelDigestSchema = z.object({
  language: z.preprocess((sent) => (typeof sent === "string" ? sent : ""), z.string()),
  ...READABLE_TEXT,
  keyPoints: z.array(z.string()).readonly(),
  fromComments: z.array(z.object({ comment: z.string(), text: z.string() }).readonly()).readonly(),
});

export type ModelDigest = z.infer<typeof ModelDigestSchema>;

export type DigestId = number & { readonly __brand: "DigestId" };

function isDigestId(id: number): id is DigestId {
  return Number.isSafeInteger(id) && id > 0;
}

export const DigestIdSchema: z.ZodType<DigestId, number> = z.number().refine(isDigestId);

export const ReaderDigestSchema = z.object({
  commentsRead: WholeCount.optional(),
  keyPoints: KeyPointsSchema,
  fromComments: FromCommentsSchema,
});

export type ReaderDigest = z.infer<typeof ReaderDigestSchema>;

export type DigestLines = Readonly<Pick<ReaderDigest, "keyPoints" | "fromComments">>;

export type DigestWords = DigestLines & { readonly title: string };

export function digestLineTexts({ keyPoints, fromComments }: DigestLines): ReadonlyArray<string> {
  return [...keyPoints, ...fromComments.map(({ text }) => text)];
}
