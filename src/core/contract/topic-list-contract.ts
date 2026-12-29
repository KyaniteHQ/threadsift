import { z } from "zod";

const ListedTopicSchema = z
  .object({ name: z.string(), itemCount: z.number().int().min(0) })
  .readonly();

export const TopicListSchema = z
  .object({
    topics: z.array(ListedTopicSchema).readonly(),
    next: z.string().nullable(),
  })
  .readonly();

export type TopicList = z.infer<typeof TopicListSchema>;
