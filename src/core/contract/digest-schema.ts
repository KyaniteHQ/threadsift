import { z } from "zod";

import { CommentId, ModelCommentId, SentCommentId } from "./comment-id.ts";
import { DIGEST_KEY_POINTS_MAX, LONG_TEXT_MAX, READABLE_TEXT } from "./digest-text.ts";
import { WholeCount } from "./whole-count.ts";

const KEPT_COMMENTS_MAX = 2000;

export const KeyPointsSchema = z
  .array(z.string().trim().min(1).max(LONG_TEXT_MAX))
  .min(1)
  .max(DIGEST_KEY_POINTS_MAX)
  .readonly();

export const SuppliedCommentIdsSchema = z.array(CommentId).max(KEPT_COMMENTS_MAX).readonly();

export const SuppliedDigestSchema = z.object({
  ...READABLE_TEXT,
  keyPoints: KeyPointsSchema,
  keptComments: SuppliedCommentIdsSchema.optional(),
});

export const DigestSchema = SuppliedDigestSchema.extend({
  keptComments: z.array(SentCommentId).max(KEPT_COMMENTS_MAX).readonly().optional(),
});

export const ModelDigestSchema = DigestSchema.extend({
  keptComments: z.array(ModelCommentId).max(KEPT_COMMENTS_MAX).readonly(),
});

export type Digest = z.infer<typeof DigestSchema>;

export type DigestId = number & { readonly __brand: "DigestId" };

function isDigestId(id: number): id is DigestId {
  return Number.isSafeInteger(id) && id > 0;
}

export const DigestIdSchema: z.ZodType<DigestId, number> = z.number().refine(isDigestId);

export type ModelDigest = z.infer<typeof ModelDigestSchema>;

export type SuppliedDigest = z.infer<typeof SuppliedDigestSchema>;

export const ReaderDigestSchema = z.object({
  commentsRead: WholeCount.optional(),
  summary: READABLE_TEXT.summary,
  keyPoints: KeyPointsSchema,
  tags: READABLE_TEXT.tags,
});

export type ReaderDigest = z.infer<typeof ReaderDigestSchema>;
