import { z } from "zod";

import { CoverTextSchema } from "./cover-text.ts";
import { ItemImageSchema } from "./item-image.ts";

const IndexTopicSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    itemCount: z.number().int().min(0),
    overviewLine: z.string().nullable(),
    image: ItemImageSchema.nullable().describe(
      "The picture the library shows for the newest Item of the Topic that has one, or null when none has.",
    ),
    cover: CoverTextSchema.nullable().describe(
      "The text of the Cover of that Item, or of the newest Item when none has a picture. Null for a Topic without Items.",
    ),
  })
  .readonly();

export type IndexTopic = z.infer<typeof IndexTopicSchema>;

export const TopicIndexSchema = z
  .object({
    topics: z.array(IndexTopicSchema).readonly(),
    total: z.number().int().min(0),
    next: z.string().nullable(),
  })
  .readonly();

export type TopicIndex = z.infer<typeof TopicIndexSchema>;
