import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

const Place = {
  id: z.string(),
  parentId: z.string().nullable(),
  depth: WholeCount,
};

const Reply = {
  kind: z.literal("comment"),
  ...Place,
  author: z.string().nullable(),
  byAuthor: z.boolean(),
  body: z.string(),
  postedAt: z.number().int().nullable(),
};

export const CommentNodeSchema = z.union([
  z.object({ ...Reply, points: z.number().int().nullable() }),
  z.object({ ...Reply, likes: z.number().int().nullable() }),
  z.object({
    kind: z.literal("stub"),
    ...Place,
    reason: z.enum(["dropped", "not-kept", "not-saved"]),
  }),
  z.object({ kind: z.literal("more"), ...Place }),
]);

export type CommentNode = z.infer<typeof CommentNodeSchema>;
