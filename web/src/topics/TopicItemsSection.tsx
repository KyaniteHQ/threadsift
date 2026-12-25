import { isEmptyResult } from "../base/filters.ts";
import { TOPIC_PAGE } from "../base/topic-text.ts";
import { EmptyState } from "../kit/EmptyState.tsx";
import { LoadMore } from "../kit/LoadMore.tsx";
import { useLoadMoreFocus } from "../kit/use-load-more-focus.ts";
import { useShownRows } from "../store/use-hidden.ts";
import { topicItemIds } from "./topic-state.ts";
import type { TopicReady } from "./topic-state.ts";
import { TopicItemRow } from "./TopicItemRow.tsx";

export function TopicItemsSection({
  state,
  loadMore,
}: Readonly<{ state: TopicReady; loadMore: () => boolean }>) {
  const items = useShownRows(state.items, topicItemIds);
  const { list, more } = useLoadMoreFocus(loadMore, {
    count: items.length,
    more: state.more,
  });

  if (isEmptyResult(items.length, state.next)) {
    return <EmptyState heading={TOPIC_PAGE.emptyHeading} line={TOPIC_PAGE.emptyLine} />;
  }

  return (
    <section>
      <h2 className="vh">{TOPIC_PAGE.itemsHeading}</h2>
      <ol ref={list} role="list" className="ti-list" data-topic={state.topic.color}>
        {items.map((item) => (
          <TopicItemRow key={item.id} item={item} />
        ))}
      </ol>
      {state.next === null ? null : (
        <LoadMore
          more={state.more}
          failedText={TOPIC_PAGE.loadMoreFailed}
          disabled={state.more === "loading"}
          loadMore={more}
        />
      )}
    </section>
  );
}
