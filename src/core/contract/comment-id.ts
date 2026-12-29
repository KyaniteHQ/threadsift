import { z } from "zod";

const SENT_PREFIX_PATTERN = "[tT]1_";

const BARE_ID_PATTERN = String.raw`[A-Za-z\d]+`;

export const COMMENT_ID_MAX = 29;

const SENT_ID_MAX = "t1_".length + COMMENT_ID_MAX;

export const CommentId = z
  .string()
  .max(COMMENT_ID_MAX)
  .regex(new RegExp(`^${BARE_ID_PATTERN}$`, "u"))
  .toLowerCase();

const SENT_FULLNAME = new RegExp(`^${SENT_PREFIX_PATTERN}(${BARE_ID_PATTERN})$`, "u");

function withoutFullnamePrefix(id: string): string {
  const bare = SENT_FULLNAME.exec(id)?.[1];

  return bare !== undefined && CommentId.safeParse(bare).success ? bare : id;
}

export const SentCommentId = z
  .string()
  .max(SENT_ID_MAX)
  .regex(new RegExp(`^(?:${SENT_PREFIX_PATTERN})?${BARE_ID_PATTERN}$`, "u"))
  .transform(withoutFullnamePrefix)
  .pipe(CommentId);

function canonicalOrSent(id: string): string {
  const bare = withoutFullnamePrefix(id);
  const parsed = CommentId.safeParse(bare);

  return parsed.success ? parsed.data : bare;
}

export const ModelCommentId = z
  .string()
  .max(SENT_ID_MAX)
  .transform(canonicalOrSent)
  .pipe(z.string().max(SENT_ID_MAX));
