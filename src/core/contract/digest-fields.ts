import { z } from "zod";

import { TopicColorSchema } from "./topic-color.ts";

export const DIGEST_FIELDS = {
  digestTitle: z.string().nullable(),
  digestTopic: z.string().nullable(),
  digestTopicKey: z
    .string()
    .nullable()
    .describe(
      "The key the Instance stores the Item's Topic under, which the `topic` filter takes, or null when the Item has no Topic.",
    ),
  digestTopicColor: TopicColorSchema.nullable(),
} as const;
