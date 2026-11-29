import { EmptyState } from "./EmptyState.tsx";
import { TOPIC_PAGE } from "./topic-text.ts";

export function TopicMissing() {
  return (
    <EmptyState heading={TOPIC_PAGE.notFoundHeading} line={TOPIC_PAGE.notFoundLine} link="index" />
  );
}
