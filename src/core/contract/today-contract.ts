import { z } from "zod";

import { SOURCES } from "./item-contract.ts";
import { DAY_MS } from "./time-units.ts";

export const ResurfacedOnSchema = z.number().int().multipleOf(DAY_MS);

export const DAY_CHANGED = "day-changed";

export const DAY_CHANGED_REFUSAL = {
  error: "The page was opened on an earlier UTC day. Read the first page again.",
  code: DAY_CHANGED,
} as const;

export const DayChangedSchema = z.object({ error: z.string(), code: z.literal(DAY_CHANGED) });

export const TodayItemSchema = z
  .object({
    id: z.number().int(),
    source: z.enum(SOURCES),
    title: z.string().nullable(),
    summary: z.string().nullable(),
    savedAt: z.number().int(),
  })
  .readonly();

export type TodayItem = z.infer<typeof TodayItemSchema>;

const TodayFirstSchema = z
  .object({
    saved: z.number().int().min(0),
    older: TodayItemSchema.nullable(),
    restoring: z.boolean(),
  })
  .readonly();

export const TodayPageResponseSchema = z.object({
  items: z.array(TodayItemSchema).readonly(),
  next: z.string().nullable(),
});

export const TodayListResponseSchema = TodayPageResponseSchema.extend({ first: TodayFirstSchema });

export const TodayReadResponseSchema = TodayPageResponseSchema.extend({
  first: TodayFirstSchema.optional(),
});

export type TodayPage = z.infer<typeof TodayPageResponseSchema>;

export type TodayList = z.infer<typeof TodayListResponseSchema>;
