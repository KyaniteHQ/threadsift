import { z } from "zod";

import { DigestFailureSchema } from "./digest-failure.ts";
import { DIGEST_OUTCOMES } from "./item-contract.ts";
import { TopicColorSchema } from "./topic-color.ts";

export const DIGEST_FIELDS = {
  digestTitle: z.string().nullable(),
  digestTopic: z.string().nullable(),
  digestTopicKey: z
    .string()
    .nullable()
    .describe(
      "The key the Instance stores the Item's Topic under, which is the address of its Topic page, or null when the Item has no Topic.",
    ),
  digestTopicColor: TopicColorSchema.nullable(),
  digestOutcome: z.enum(DIGEST_OUTCOMES),
  digestFailure: DigestFailureSchema.nullable(),
} as const;
