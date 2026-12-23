import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const READING_PROGRESS_MIN = 1;
export const READING_PROGRESS_MAX = 100;

export const ReadingProgressSchema = z
  .number()
  .int()
  .min(READING_PROGRESS_MIN)
  .max(READING_PROGRESS_MAX);

export type ReadingProgress = z.infer<typeof ReadingProgressSchema>;

export const ReadingProgressRequestSchema = z.object({
  percent: ReadingProgressSchema.nullable(),
  readToEnd: z.literal(true).optional(),
  database: z.string().min(1),
  revision: WholeCount,
  itemRevision: WholeCount.optional(),
});

export type ReadingProgressRequest = z.infer<typeof ReadingProgressRequestSchema>;

export const ReadMarkRequestSchema = z.object({
  read: z.boolean(),
  itemRevision: WholeCount,
});

export type ReadMarkRequest = z.infer<typeof ReadMarkRequestSchema>;
