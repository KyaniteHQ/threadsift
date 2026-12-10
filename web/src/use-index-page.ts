import { TopicIndexSchema } from "../../src/core/contract/topic-index-contract.ts";
import type { TopicIndex } from "../../src/core/contract/topic-index-contract.ts";
import { parsedFrom, withCursor } from "./calls.ts";
import { samePages, usePagedRead } from "./use-paged-read.ts";

function fetchTopicIndex(cursor: string | null, signal: AbortSignal): Promise<TopicIndex> {
  return parsedFrom("GET", withCursor("/api/topics", cursor), TopicIndexSchema, { signal });
}

const INDEX_READS = samePages(fetchTopicIndex);

function withMoreTopics(shown: Readonly<TopicIndex>, added: Readonly<TopicIndex>): TopicIndex {
  return { ...added, topics: [...shown.topics, ...added.topics] };
}

export function useIndexPage() {
  return usePagedRead(INDEX_READS, withMoreTopics);
}
