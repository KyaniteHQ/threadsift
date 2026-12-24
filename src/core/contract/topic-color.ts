import { z } from "zod";

const TOPIC_COLORS = 8;

export const TopicColorSchema = z
  .number()
  .int()
  .min(0)
  .max(TOPIC_COLORS - 1)
  .describe(
    `The colour of the Topic, one of ${String(TOPIC_COLORS)}. The first ${String(TOPIC_COLORS)} Topics of an Instance each have their own.`,
  );

export function topicColor(topicId: number): number {
  return topicId % TOPIC_COLORS;
}
