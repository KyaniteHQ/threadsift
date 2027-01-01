import { z } from "zod";

import { CanonicalNumberSchema } from "./canonical-number.ts";
import { CLAIM_MARGIN_MS } from "./job-contract.ts";
import { DAY_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";

export const EXPORT_STATES = ["running", "ready", "failed", "removing", "expired"] as const;

export const ENDED_EXPORT_STATES = ["failed", "removing", "expired"] as const;

export const EXPORT_DOWNLOAD_PATH = "/api/export/{id}/download";

export const EXPORT_SLICE_DEADLINE_MS = 600_000;

export const SETTLE_MS = EXPORT_SLICE_DEADLINE_MS + CLAIM_MARGIN_MS;

export const EXPORT_SLICE_BYTES = 8 * 1024 * 1024;

export const EXPORT_PAGE_ROWS = 2000;

export const EXPORT_SLICE_ITEMS = 400;

export const ITEM_FILES_STREAM = "item-files";

export const CHANGES_STREAM = "changes";

export const EXPORT_CHANGE_PASSES = 50;

const CHANGE_STAGES = ["records", "notes", "files"] as const;

export const EXPORT_ENTRY_BYTES = 8 * 1024 * 1024;

export const EXPORT_KEEP_MS = DAY_MS;

export const EXPORT_CLEANUP_BATCH = 5;

export const EXPORT_FAILURES = [
  "gave-up",
  "cancelled",
  "replaced",
  "x-post-removed",
  "record-refused",
  "library-busy",
  "copy-refused",
  "copy-not-restorable",
] as const;

export type ExportFailure = (typeof EXPORT_FAILURES)[number];

const SHOWN_EXPORT_FAILURES = [
  "gave-up",
  "x-post-removed",
  "record-refused",
  "library-busy",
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

export const ChangeRecordsSchema = z
  .object({
    pass: z.number().int().min(1).max(EXPORT_CHANGE_PASSES),
    table: z.string().min(1),
    files: z.number().int().min(1),
    rows: z.number().int().min(1),
  })
  .readonly();

export type ChangeRecords = z.infer<typeof ChangeRecordsSchema>;

export const FilePassesSchema = z
  .array(z.number().int().min(1).max(EXPORT_CHANGE_PASSES))
  .max(EXPORT_CHANGE_PASSES)
  .refine((passes) => passes.every((pass, index) => pass > (passes[index - 1] ?? 0)))
  .readonly();

const ChangesTallySchema = z
  .object({
    pass: z.number().int().min(0).max(EXPORT_CHANGE_PASSES),
    from: WholeCount,
    upto: WholeCount.nullable(),
    stage: z.enum(CHANGE_STAGES),
    table: WholeCount,
    after: WholeCount,
    filePasses: FilePassesSchema,
    ends: z.array(WholeCount).readonly(),
    records: z.array(ChangeRecordsSchema).readonly(),
  })
  .readonly();

export type ChangesTally = z.infer<typeof ChangesTallySchema>;

const UnfinishedSchema = z
  .object({ openItems: WholeCount, suppliedDigests: WholeCount, pendingPages: WholeCount })
  .readonly();

export type Unfinished = z.infer<typeof UnfinishedSchema>;

const RefusedRecordsSchema = z
  .object({ count: WholeCount, itemIds: z.array(z.number().int()).readonly() })
  .readonly();

export type RefusedRecords = z.infer<typeof RefusedRecordsSchema>;

export const REFUSED_ITEMS_SHOWN = 5;

const StoredFilesSchema = z
  .object({
    read: WholeCount,
    gone: WholeCount,
    tooLarge: WholeCount,
    itemIds: z.array(z.number().int()).readonly(),
  })
  .readonly();

export type StoredFiles = z.infer<typeof StoredFilesSchema>;

export const NO_STORED_FILES: StoredFiles = { read: 0, gone: 0, tooLarge: 0, itemIds: [] };

export function incompleteFilesOf({ gone, tooLarge }: StoredFiles): number {
  return gone + tooLarge;
}

const HeldSchema = z.object({ items: WholeCount, waitingLinks: WholeCount }).readonly();

const CopyUploadSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("parts"),
      id: z.string().min(1),
      etags: z.array(z.string().min(1)).readonly(),
    })
    .readonly(),
  z.object({ kind: z.literal("whole"), id: z.string().min(1).nullable() }).readonly(),
]);

export type CopyUpload = z.infer<typeof CopyUploadSchema>;

const ExportTallySchema = z
  .object({
    tables: z
      .record(z.string(), z.object({ files: WholeCount, rows: WholeCount }).readonly())
      .readonly(),
    openItems: WholeCount,
    generations: z.array(WholeCount).readonly(),
    pieces: z
      .array(z.object({ data: WholeCount, directory: WholeCount }).readonly())
      .readonly()
      .default([]),
    partial: PartialItemSchema.nullable(),
    changes: ChangesTallySchema,
    unfinished: UnfinishedSchema.nullable(),
    refused: RefusedRecordsSchema,
    stored: StoredFilesSchema.default(NO_STORED_FILES),
    held: HeldSchema.optional(),
    upload: CopyUploadSchema.optional(),
  })
  .readonly();

export type ExportTally = z.infer<typeof ExportTallySchema>;

export function tallyOf({ tally }: Readonly<{ tally: string }>): ExportTally {
  return ExportTallySchema.parse(JSON.parse(tally));
}

export const NO_TALLY: ExportTally = {
  tables: {},
  openItems: 0,
  generations: [],
  pieces: [],
  partial: null,
  changes: {
    pass: 0,
    from: 0,
    upto: null,
    stage: "records",
    table: 0,
    after: 0,
    filePasses: [],
    ends: [],
    records: [],
  },
  unfinished: null,
  refused: { count: 0, itemIds: [] },
  stored: NO_STORED_FILES,
};

export const TitledItemsSchema = z
  .array(z.object({ id: CanonicalNumberSchema, title: z.string().nullable() }))
  .readonly();

const RunningExportSchema = z.object({
  state: z.literal("running"),
  id: z.number().int().positive(),
  entries: WholeCount,
  dataBytes: WholeCount,
  openItems: WholeCount,
});

const ReadyExportSchema = z.object({
  state: z.literal("ready"),
  id: z.number().int().positive(),
  entries: WholeCount,
  openItems: WholeCount,
  suppliedDigests: z.boolean(),
  pendingPages: z.boolean(),
  zipBytes: WholeCount,
  directoryBytes: WholeCount,
  refusedRecords: WholeCount,
  refusedItems: TitledItemsSchema,
  incompleteFiles: WholeCount,
  incompleteItems: TitledItemsSchema,
});

const FailedExportSchema = z.object({
  state: z.literal("failed"),
  id: z.number().int().positive(),
  failure: z.enum(SHOWN_EXPORT_FAILURES),
});

export const ExportStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("none") }),
  RunningExportSchema,
  ReadyExportSchema,
  FailedExportSchema,
]);

export type ExportStatus = z.infer<typeof ExportStatusSchema>;
