import { z } from "zod";

import { CanonicalNumberSchema } from "./canonical-number.ts";
import { CoverTextSchema } from "./cover-text.ts";
import { SOURCES } from "./item-contract.ts";
import { ItemImageSchema } from "./item-image.ts";
import { HttpUrlSchema } from "./item-wire.ts";
import { ReadingProgressSchema } from "./reading-progress.ts";
import { DAY_MS } from "./time-units.ts";
import { TopicColorSchema } from "./topic-color.ts";
import { WholeCount } from "./whole-count.ts";

export const ResurfacedOnSchema = z.number().int().multipleOf(DAY_MS);

export const NEW_TODAY_MAX = 3;

export const SHELF_WITHOUT_MAX = 50;

const OLDER_CHANGED = "older-changed";

export const OLDER_CHANGED_REFUSAL = {
  error: "This Item is not the older Item of the day any more. Read the shelf again",
  code: OLDER_CHANGED,
} as const;

export const OlderChangedSchema = z.object({
  error: z.string(),
  code: z.literal(OLDER_CHANGED),
});

const ShelfItemSchema = z
  .object({
    id: z.number().int(),
    source: z.enum(SOURCES),
    title: z.string().nullable(),
    normalizedUrl: HttpUrlSchema,
    summary: z.string().nullable(),
    digestTopic: z.string().nullable(),
    digestTopicKey: z
      .string()
      .nullable()
      .describe("The key of the Item's Topic, or null when the Item has no Topic."),
    digestTopicColor: TopicColorSchema.nullable(),
    image: ItemImageSchema.nullable().describe(
      "The picture the library shows for the Item, by the rule of the Item list.",
    ),
    cover: CoverTextSchema.describe(
      "The text of the Item's Cover, which stands in place of a picture: a `quote` from the Item, or the `place` it came from.",
    ),
    savedAt: z.number().int(),
    revision: WholeCount,
    readingProgress: ReadingProgressSchema.nullable(),
    readToEnd: z.boolean(),
  })
  .readonly();

export type ShelfItem = z.infer<typeof ShelfItemSchema>;

export const ShelfResponseSchema = z
  .object({
    day: ResurfacedOnSchema,
    reading: ShelfItemSchema.nullable(),
    newToday: z.array(ShelfItemSchema).max(NEW_TODAY_MAX).readonly(),
    older: ShelfItemSchema.nullable(),
    restoring: z.boolean(),
  })
  .readonly();

export type Shelf = z.infer<typeof ShelfResponseSchema>;

export const OlderSwapRequestSchema = z.object({
  replaces: CanonicalNumberSchema,
  day: ResurfacedOnSchema,
});

export type OlderSwapRequest = z.infer<typeof OlderSwapRequestSchema>;

export const OlderSwapResponseSchema = z.object({ older: ShelfItemSchema });
