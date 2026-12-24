import { z } from "zod";

import { SOURCES } from "./item-contract.ts";
import { ItemImageSchema } from "./item-image.ts";
import { TopicColorSchema } from "./topic-color.ts";

const IndexTopicSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    color: TopicColorSchema,
    itemCount: z.number().int().min(0),
    overviewLine: z.string().nullable(),
    image: ItemImageSchema.nullable().describe(
      "The picture the library shows for the newest Item of the Topic that has one, or null when none has.",
    ),
    source: z
      .enum(SOURCES)
      .nullable()
      .describe(
        "The Source of that Item, or of the newest Item when none has a picture. Null for a Topic without Items.",
      ),
    cover: z
      .string()
      .nullable()
      .describe(
        "The text of the Cover of the same Item. Null when the Item has no words for one, so its Cover shows the mark of its Source, and for a Topic without Items.",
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
