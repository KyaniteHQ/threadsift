import { z } from "zod";

import { WholeCount } from "./whole-count.ts";

export const CountsSchema = z.record(z.string(), WholeCount).readonly();

export const CheckCursorSchema = z
  .object({
    entry: WholeCount,
    offset: WholeCount,
    line: WholeCount,
    crc: WholeCount,
    rows: CountsSchema,
    open: WholeCount,
  })
  .readonly();

export type CheckCursor = z.infer<typeof CheckCursorSchema>;

export const START_CHECK: CheckCursor = { entry: 0, offset: 0, line: 0, crc: 0, rows: {}, open: 0 };
