import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

const Place = {
  id: z.string(),
  parentId: z.string().nullable(),
  depth: WholeCount,
};

export const CommentNodeSchema = z
  .discriminatedUnion("kind", [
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
  ])
  .describe(
    "`stub` stands in for a comment whose text is not shown: `dropped` says too little, `not-kept` is no Kept comment and `not-saved` is not in the library. `more` stands in for comments that the Source can have and the library does not.",
  );

export type CommentNode = z.infer<typeof CommentNodeSchema>;
