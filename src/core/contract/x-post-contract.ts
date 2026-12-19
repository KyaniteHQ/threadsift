import { z } from "zod";

import { WholeCount } from "./whole-count.ts";
import { StatusIdSchema, XHandle } from "./x-wire.ts";

export const X_POST_ROLES = ["post", "quoted", "follow-up"] as const;

export type XPostRole = (typeof X_POST_ROLES)[number];

export const QuotedPostSchema = z
  .object({
    id: StatusIdSchema,
    author: XHandle,
    postedAt: z.int().nullable(),
    start: WholeCount,
  })
  .readonly();

export const QuoteChainSchema = z.array(QuotedPostSchema).readonly();

export type QuoteChain = z.infer<typeof QuoteChainSchema>;
