import { z } from "zod";

import { SOURCES } from "./item-contract.ts";
import { TopicColorSchema } from "./topic-color.ts";

const CountedNameSchema = z.object({
  key: z.string(),
  name: z.string(),
  count: z.number().int(),
});

const CountedTopicSchema = CountedNameSchema.extend({ color: TopicColorSchema });

function counted<Key extends z.ZodType<string>>(key: Key) {
  return z.array(z.object({ key, count: z.number().int() })).readonly();
}

export const FilterCountsSchema = z
  .object({
    providerSaved: z.boolean(),
    total: z.number().int(),
    sources: counted(z.enum(SOURCES)),
    topics: z.array(CountedTopicSchema).readonly(),
    tags: z.array(CountedNameSchema).readonly(),
  })
  .describe(
    "`total` is the number of Items in the library, whatever the filters. A `count` covers the Items that fit `q` and the other filters. `key` is the value that the filter takes.",
  );

export type CountedName = z.infer<typeof CountedNameSchema>;

export type CountedTopic = z.infer<typeof CountedTopicSchema>;

export type FilterCounts = z.infer<typeof FilterCountsSchema>;
