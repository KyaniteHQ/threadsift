import { z } from "zod";

import { DAY_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";

export const UNDO_MS = 7 * DAY_MS;

export function tidySchema<Name extends z.ZodType>(name: Name) {
  const from = z.array(name).readonly();
  const items = z.array(z.number().int()).readonly();

  return z.object({
    topics: z.array(z.object({ from, to: z.string() })).readonly(),
    moves: z.array(z.object({ items, topic: z.string() })).readonly(),
    tags: z.array(z.object({ from, to: z.string().nullable() })).readonly(),
  });
}

export const TidyStepsSchema = tidySchema(z.string());

export const RecordedStepsSchema = TidyStepsSchema.extend({ items: WholeCount.optional() });

export type RecordedSteps = Readonly<z.infer<typeof RecordedStepsSchema>>;

export type TidySteps = Readonly<z.infer<typeof TidyStepsSchema>>;

const TidyingSchema = z.object({
  id: z.number().int().positive(),
  caller: z.string().nullable(),
  items: WholeCount,
  topics: TidyStepsSchema.shape.topics,
  moves: z.array(z.object({ items: WholeCount, topic: z.string() })).readonly(),
  tags: TidyStepsSchema.shape.tags,
  corrected: z
    .array(z.object({ id: z.number().int().positive(), title: z.string().nullable() }))
    .readonly(),
});

export type Tidying = Readonly<z.infer<typeof TidyingSchema>>;

export const TidyingsSchema = z.object({ tidyings: z.array(TidyingSchema).readonly() });

export const UndoneSchema = z.object({ kept: WholeCount });
