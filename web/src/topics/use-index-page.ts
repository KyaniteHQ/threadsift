import { useMemo } from "react";

import { TopicIndexSchema } from "../../../src/core/contract/topic-index-contract.ts";
import type { IndexTopic, TopicIndex } from "../../../src/core/contract/topic-index-contract.ts";
import { parsedFrom, withCursor } from "../base/calls.ts";
import { usePolling } from "../base/use-polling.ts";
import { samePages, usePagedRead } from "../kit/use-paged-read.ts";
import { useHidden } from "../store/use-hidden.ts";

function fetchTopicIndex(cursor: string | null, signal: AbortSignal): Promise<TopicIndex> {
  return parsedFrom("GET", withCursor("/api/topics", cursor), TopicIndexSchema, { signal });
}

const INDEX_READS = samePages(fetchTopicIndex);

const NO_TOPICS: ReadonlyArray<IndexTopic> = [];

const NO_PICTURE = { image: null, source: null, cover: null } as const;

function withMoreTopics(shown: Readonly<TopicIndex>, added: Readonly<TopicIndex>): TopicIndex {
  return { ...added, topics: [...shown.topics, ...added.topics] };
}

function coversLoaded(shown: Readonly<TopicIndex>, loaded: Readonly<TopicIndex>): boolean {
  return shown.topics.length >= loaded.topics.length;
}

export function useIndexPage() {
  const { state, retry, refresh, loadMore } = usePagedRead(INDEX_READS, withMoreTopics);
  const hidden = useHidden();
  const loaded = state.status === "ready" ? state.topics : NO_TOPICS;
  const stale = loaded.some(({ itemId }) => itemId !== null && hidden.get(itemId) === "gone");

  usePolling(stale, () => refresh(coversLoaded));

  const topics = useMemo(
    () =>
      loaded.map((topic) =>
        topic.itemId !== null && hidden.has(topic.itemId) ? { ...topic, ...NO_PICTURE } : topic,
      ),
    [hidden, loaded],
  );

  return { state: state.status === "ready" ? { ...state, topics } : state, retry, loadMore };
}
