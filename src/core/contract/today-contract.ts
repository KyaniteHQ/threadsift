import { z } from "zod";

import { SOURCES } from "./item-contract.ts";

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
  .object({ saved: z.number().int().min(0), older: TodayItemSchema.nullable() })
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
