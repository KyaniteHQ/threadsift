import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const REPLACED_PAGES_PER_UNIT = 32;

export const RESTORE_TASK_COLLISIONS = 256;

export const KEPT_PASS_IDS = 16_384;

export const RESTORE_RESCAN_ENTRIES = 32;

const Counts = z.record(z.string(), WholeCount).readonly();

export const ReplacedCheckSchema = z
  .object({
    rows: Counts,
    last: z.record(z.string(), z.number().int()).readonly(),
    owed: Counts,
    found: Counts,
    references: WholeCount,
    open: WholeCount,
    collisions: z
      .array(z.tuple([WholeCount, z.string()]).readonly())
      .max(RESTORE_TASK_COLLISIONS)
      .readonly(),
    pass: WholeCount,
    bits: z.string(),
    rescan: z.object({ file: WholeCount, offset: WholeCount }).readonly(),
  })
  .readonly();

export type ReplacedCheckState = z.infer<typeof ReplacedCheckSchema>;

export const START_REPLACED_CHECK: ReplacedCheckState = {
  rows: {},
  last: {},
  owed: {},
  found: {},
  references: 0,
  open: 0,
  collisions: [],
  pass: 0,
  bits: "",
  rescan: { file: 0, offset: 0 },
};

export const CheckCursorSchema = z
  .object({
    entry: WholeCount,
    offset: WholeCount,
    line: WholeCount,
    crc: WholeCount,
    rows: Counts,
    open: WholeCount.default(0),
    replaced: ReplacedCheckSchema.optional(),
  })
  .readonly();

export type CheckCursor = z.infer<typeof CheckCursorSchema>;

export const START_CHECK: CheckCursor = { entry: 0, offset: 0, line: 0, crc: 0, rows: {}, open: 0 };
