import { z } from "zod";

export const TOPIC_COLORS = 8;

export const TopicColorSchema = z
  .number()
  .int()
  .min(0)
  .max(TOPIC_COLORS - 1)
  .describe(
    `The colour of the Topic, one of ${String(TOPIC_COLORS)}. New Topics take them in turn.`,
  );

export function topicColor(topicId: number): number {
  return ((topicId % TOPIC_COLORS) + TOPIC_COLORS) % TOPIC_COLORS;
}
