import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const REPLACED_PAGE_IDS = 1024;

export const REPLACED_PAGE_BYTES = 128 * 1024;

export const REPLACED_TASK_IDS = 2048;

export const REPLACED_PAGES_MAX = 2048;

export const REPLACED_TASK_PAGES_MAX = 4096;

export const REPLACED_ATTEMPTS = 8;

export const CATALOG_TABLES = ["items", "topics", "tags"] as const;

export const ATTEMPT_TABLES = [
  "github_repos",
  "threads",
  "thread_comments",
  "media",
  "ai_tasks",
  "digests",
  "item_tags",
] as const;

export const WINNING_TABLES = [...CATALOG_TABLES, ...ATTEMPT_TABLES] as const;

export const TASK_ROLE = { superseded: 0, winning: 1, kept: 2 } as const;

export const TASK_ROLES = [TASK_ROLE.superseded, TASK_ROLE.winning, TASK_ROLE.kept] as const;

export type TaskRole = (typeof TASK_ROLES)[number];

export const REPLACEMENT_REFUSALS = [
  "line",
  "attempts",
  "stamp",
  "file-key",
  "task-id",
  "task-shared",
  "task-owner",
  "pages",
  "tally",
  "manifest",
] as const;

export type ReplacementRefusal = (typeof REPLACEMENT_REFUSALS)[number];

const Id = z.number().int().positive();

const ChunkSchema = z
  .object({
    first: z.number().int(),
    last: z.number().int(),
    count: WholeCount,
    kept: WholeCount,
    key: z.string().min(1),
  })
  .readonly();

export type Chunk = z.infer<typeof ChunkSchema>;

const Attempt = z.number().int().min(1).max(REPLACED_ATTEMPTS);

const IndexEntrySchema = z.tuple([Id, Attempt, WholeCount, WholeCount]).readonly();

export type IndexEntry = z.infer<typeof IndexEntrySchema>;

export const CHANGED_STAGES = ["note", "files", "records", "publish"] as const;

const ChangedPartialSchema = z
  .object({
    id: Id,
    attempt: Attempt,
    tries: Attempt,
    missed: WholeCount,
    listedAt: z.number().int(),
    stamp: z.string().nullable(),
    tOld: WholeCount,
    stage: z.enum(CHANGED_STAGES),
    written: z.array(z.string().min(1)).readonly(),
    table: WholeCount,
    after: z.number().int().nullable(),
    refs: z.tuple([WholeCount, WholeCount, WholeCount]).readonly(),
  })
  .readonly();

export type ChangedPartial = z.infer<typeof ChangedPartialSchema>;

export const ReplacedTallySchema = z
  .object({
    catalogLast: z
      .object({ topics: z.number().int().nullable(), tags: z.number().int().nullable() })
      .readonly(),
    seenItems: z.array(ChunkSchema).readonly(),
    seenDigests: z.array(ChunkSchema).readonly(),
    taskChunks: z.array(ChunkSchema).readonly(),
    taskRuns: z.array(z.array(ChunkSchema).readonly()).readonly(),
    unstorable: Id.nullable(),
    published: WholeCount,
    digests: WholeCount,
    openItems: WholeCount,
    supersededOpen: WholeCount,
    pendingChange: z.tuple([z.number().int(), z.number().int()]).readonly(),
    pending: z.array(IndexEntrySchema).max(REPLACED_PAGE_IDS).readonly(),
    pages: z
      .array(z.object({ first: Id, last: Id, count: z.number().int().min(1) }).readonly())
      .max(REPLACED_PAGES_MAX)
      .readonly(),
    records: z
      .array(
        z
          .object({
            folder: z.number().int().min(0).max(REPLACED_ATTEMPTS),
            table: z.enum(WINNING_TABLES),
            files: z.number().int().min(1),
            rows: WholeCount,
          })
          .readonly(),
      )
      .readonly(),
    partial: ChangedPartialSchema.nullable(),
    misses: z.array(z.tuple([Id, z.number().int().min(1)]).readonly()).readonly(),
    marks: z.array(z.tuple([WholeCount, WholeCount, z.number().int()]).readonly()).readonly(),
    taskPages: WholeCount,
    changedAfter: WholeCount.nullable(),
  })
  .readonly();

export type ReplacedTally = z.infer<typeof ReplacedTallySchema>;

export const NO_REPLACED: ReplacedTally = {
  catalogLast: { topics: null, tags: null },
  seenItems: [],
  seenDigests: [],
  taskChunks: [],
  taskRuns: [],
  unstorable: null,
  published: 0,
  digests: 0,
  openItems: 0,
  supersededOpen: 0,
  pendingChange: [0, 0],
  pending: [],
  pages: [],
  records: [],
  partial: null,
  misses: [],
  marks: [],
  taskPages: 0,
  changedAfter: null,
};
