import { z } from "zod";

import { NO_REPLACED, ReplacedTallySchema } from "./export-replaced.ts";
import { CLAIM_MARGIN_MS } from "./job-contract.ts";
import { DAY_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";

export const EXPORT_STATES = ["running", "ready", "failed", "removing", "expired"] as const;

export const EXPORT_DOWNLOAD_PATH = "/api/export/{id}/download";

export const EXPORT_SLICE_DEADLINE_MS = 600_000;

export const SETTLE_MS = EXPORT_SLICE_DEADLINE_MS + CLAIM_MARGIN_MS;

export const EXPORT_SLICE_BYTES = 8 * 1024 * 1024;

export const EXPORT_PAGE_ROWS = 2000;

export const EXPORT_SLICE_ITEMS = 40;

export const ITEM_FILES_STREAM = "item-files";

export const END_STREAMS = ["changed-items", "changed-topics", "changed-tags", "finalize"] as const;

export type EndStream = (typeof END_STREAMS)[number];

export const EXPORT_ENTRY_BYTES = 8 * 1024 * 1024;

export const EXPORT_KEEP_MS = DAY_MS;

export const EXPORT_CLEANUP_BATCH = 5;

export {
  REPLACED_PAGE_IDS,
  REPLACED_PAGE_BYTES,
  REPLACED_TASK_IDS,
  REPLACED_PAGES_MAX,
  REPLACED_TASK_PAGES_MAX,
  REPLACED_ATTEMPTS,
  CATALOG_TABLES,
  ATTEMPT_TABLES,
  WINNING_TABLES,
  TASK_ROLE,
  TASK_ROLES,
  REPLACEMENT_REFUSALS,
  CHANGED_STAGES,
  NO_REPLACED,
  type TaskRole,
  type ReplacementRefusal,
  type Chunk,
  type IndexEntry,
  type ChangedPartial,
  type ReplacedTally,
} from "./export-replaced.ts";

export const EXPORT_FAILURES = [
  "gave-up",
  "cancelled",
  "replaced",
  "list-changed",
  "x-post-removed",
  "record-refused",
  "replacement-refused",
] as const;

export type ExportFailure = (typeof EXPORT_FAILURES)[number];

const SHOWN_EXPORT_FAILURES = [
  "gave-up",
  "list-changed",
  "x-post-removed",
  "record-refused",
  "replacement-refused",
] as const satisfies ReadonlyArray<ExportFailure>;

export type ShownExportFailure = (typeof SHOWN_EXPORT_FAILURES)[number];

export function isShownFailure(failure: ExportFailure | null): failure is ShownExportFailure {
  return SHOWN_EXPORT_FAILURES.some((shown) => shown === failure);
}

const PartialItemSchema = z
  .object({
    id: z.number().int().positive(),
    written: z.array(z.string().min(1)).min(1).readonly(),
  })
  .readonly();

export type PartialItem = z.infer<typeof PartialItemSchema>;

const ExportTallySchema = z
  .object({
    tables: z
      .record(z.string(), z.object({ files: WholeCount, rows: WholeCount }).readonly())
      .readonly(),
    openItems: WholeCount,
    recordsOpenWork: z.boolean().default(false),
    pendingDigests: z.boolean().default(false),
    pendingPages: z.boolean().default(false),
    pendingCounts: z.tuple([WholeCount, WholeCount]).readonly().nullable().default(null),
    generations: z.array(WholeCount).readonly(),
    list: z.string(),
    partial: PartialItemSchema.nullable().default(null),
    replaced: ReplacedTallySchema.default(NO_REPLACED),
  })
  .readonly();

export type ExportTally = z.infer<typeof ExportTallySchema>;

export function tallyOf({ tally }: Readonly<{ tally: string }>): ExportTally {
  return ExportTallySchema.parse(JSON.parse(tally));
}

export function resumableTally({ tally }: Readonly<{ tally: string }>): ExportTally | null {
  const parsed = ExportTallySchema.safeParse(JSON.parse(tally));

  return parsed.success ? parsed.data : null;
}

export const NO_TALLY: ExportTally = {
  tables: {},
  openItems: 0,
  recordsOpenWork: false,
  pendingDigests: false,
  pendingPages: false,
  pendingCounts: [0, 0],
  generations: [],
  list: "",
  partial: null,
  replaced: NO_REPLACED,
};

const RunningExportSchema = z.object({
  state: z.literal("running"),
  id: z.number().int().positive(),
  createdAt: z.number().int(),
  entries: WholeCount,
  dataBytes: WholeCount,
  parts: WholeCount,
  openItems: WholeCount,
});

const ReadyExportSchema = z.object({
  state: z.literal("ready"),
  id: z.number().int().positive(),
  createdAt: z.number().int(),
  finishedAt: z.number().int(),
  entries: WholeCount,
  dataBytes: WholeCount,
  parts: WholeCount,
  openItems: WholeCount,
  recordsOpenWork: z.boolean(),
  pendingDigests: z.boolean(),
  pendingPages: z.boolean(),
  zipBytes: WholeCount,
  changedAfter: WholeCount.nullable(),
});

const FailedExportSchema = z.object({
  state: z.literal("failed"),
  id: z.number().int().positive(),
  createdAt: z.number().int(),
  failure: z.enum(SHOWN_EXPORT_FAILURES),
});

export const ExportStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("none") }),
  RunningExportSchema,
  ReadyExportSchema,
  FailedExportSchema,
]);

export type ExportStatus = z.infer<typeof ExportStatusSchema>;

export const StartedExportSchema = z.object({ id: z.number().int().positive() });
