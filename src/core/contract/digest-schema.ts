import { z } from "zod";

import { CommentId, ModelCommentId, SentCommentId } from "./comment-id.ts";
import { READABLE_TEXT, STORED_TEXT } from "./digest-text.ts";
import { WholeCount } from "./whole-count.ts";

const KEPT_COMMENTS_MAX = 2000;

const StoredDigestSchema = z.object({
  ...STORED_TEXT,
  keyPoints: z.array(z.string().trim().min(1).max(1200)).min(1).max(12).readonly(),
  keptComments: z.array(CommentId).max(KEPT_COMMENTS_MAX).readonly().optional(),
});

export const DigestSchema = StoredDigestSchema.extend({
  ...READABLE_TEXT,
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

const PublishedDigestSchema = StoredDigestSchema.extend({ commentsRead: WholeCount.optional() });

export function parseStoredDigest(stored: string) {
  return PublishedDigestSchema.parse(JSON.parse(stored));
}

export const ReaderDigestSchema = PublishedDigestSchema.pick({
  commentsRead: true,
  summary: true,
  keyPoints: true,
  tags: true,
});

export type ReaderDigest = z.infer<typeof ReaderDigestSchema>;
