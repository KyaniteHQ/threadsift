import { z } from "zod";

import {
  DigestIdSchema,
  KeyPointsSchema,
  SuppliedCommentIdsSchema,
} from "../../../core/contract/digest-schema.ts";
import { STORED_TEXT } from "../../../core/contract/digest-text.ts";
import { parseJsonText } from "../../../core/contract/json-text.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";

function jsonCell(schema: z.ZodType) {
  return z.string().refine((text) => parseJsonText(schema, text)?.success === true);
}

export const DIGEST_CELLS = {
  id: z.number().max(RESTORE_ID_LIMIT).pipe(DigestIdSchema),
  title: STORED_TEXT.title,
  summary: STORED_TEXT.summary,
  key_points: jsonCell(KeyPointsSchema),
  comments_read: WholeCount,
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const SUPPLIED_DIGEST_CELLS = {
  title: STORED_TEXT.title,
  topic: STORED_TEXT.topic,
  tags: jsonCell(STORED_TEXT.tags),
  summary: STORED_TEXT.summary,
  key_points: jsonCell(KeyPointsSchema),
  kept_comments: jsonCell(SuppliedCommentIdsSchema),
} as const satisfies Readonly<Record<string, z.ZodType>>;
