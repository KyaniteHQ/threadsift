import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

const Place = {
  id: z.string(),
  parentId: z.string().nullable(),
  depth: WholeCount,
};

export const CommentNodeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("comment"),
    ...Place,
    author: z.string().nullable(),
    byAuthor: z.boolean(),
    body: z.string(),
    postedAt: z.number().int().nullable(),
  }),
  z.object({
    kind: z.literal("stub"),
    ...Place,
    reason: z.enum(["dropped", "not-kept", "not-saved"]),
  }),
  z.object({ kind: z.literal("more"), ...Place }),
]);

export type CommentNode = z.infer<typeof CommentNodeSchema>;
