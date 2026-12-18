import { z } from "zod";

import { KeyPointsSchema } from "../contract/digest-schema.ts";
import { STORED_TEXT } from "../contract/digest-text.ts";
import { parseJsonText } from "../contract/json-text.ts";
import { WholeCount } from "../contract/whole-count.ts";

export const DIGEST_CELLS = {
  title: STORED_TEXT.title,
  summary: STORED_TEXT.summary,
  key_points: z.string().refine((text) => parseJsonText(KeyPointsSchema, text)?.success === true),
  comments_read: WholeCount,
} as const satisfies Readonly<Record<string, z.ZodType>>;
