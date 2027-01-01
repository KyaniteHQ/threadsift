import { z } from "zod";

import { TopicColorSchema } from "./topic-color.ts";

export const DIGEST_FIELDS = {
  digestTitle: z.string().nullable(),
  digestLanguage: z
    .string()
    .nullable()
    .describe(
      "The language code of the Digest, and so of `shownTitle`, or null when the Instance does not know it.",
    ),
  postLanguage: z
    .string()
    .nullable()
    .describe(
      "The language code of the post or article, or null when the Instance does not know it.",
    ),
  digestTopic: z.string().nullable(),
  digestTopicKey: z
    .string()
    .nullable()
    .describe(
      "The key the Instance stores the Item's Topic under, which the `topic` filter takes, or null when the Item has no Topic.",
    ),
  digestTopicColor: TopicColorSchema.nullable(),
} as const;
