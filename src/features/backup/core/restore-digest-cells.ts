import { z } from "zod";

import {
  DigestIdSchema,
  KeyPointsSchema,
  SuppliedCommentIdsSchema,
} from "../../../core/contract/digest-schema.ts";
import { CatalogName, DIGEST_TAGS_MAX, READABLE_TEXT } from "../../../core/contract/digest-text.ts";
import { parseJsonText } from "../../../core/contract/json-text.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";

function jsonCell(schema: z.ZodType) {
  return z.string().refine((text) => parseJsonText(schema, text)?.success === true);
}

function unaltered(schema: z.ZodType<string, string>) {
  return z.string().refine((text) => schema.safeParse(text).data === text);
}

export const CatalogNameCell = unaltered(CatalogName);

export const DIGEST_CELLS = {
  id: z.number().max(RESTORE_ID_LIMIT).pipe(DigestIdSchema),
  title: unaltered(READABLE_TEXT.title),
  summary: unaltered(READABLE_TEXT.summary),
  key_points: jsonCell(KeyPointsSchema),
  comments_read: WholeCount,
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const SUPPLIED_DIGEST_CELLS = {
  title: unaltered(READABLE_TEXT.title),
  topic: CatalogNameCell,
  tags: jsonCell(z.array(CatalogNameCell).max(DIGEST_TAGS_MAX)),
  summary: unaltered(READABLE_TEXT.summary),
  key_points: jsonCell(KeyPointsSchema),
  kept_comments: jsonCell(SuppliedCommentIdsSchema),
} as const satisfies Readonly<Record<string, z.ZodType>>;
