import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult } from "./filters.ts";
import { LoadMore } from "./LoadMore.tsx";
import { tagHue } from "./tag-hue.ts";
import { TOPIC_PAGE } from "./topic-text.ts";
import { TopicItemRow } from "./TopicItemRow.tsx";
import { useShownRows } from "./use-hidden.ts";
import { useLoadMoreFocus } from "./use-load-more-focus.ts";
import type { TopicReady } from "./use-topic-page.ts";

const itemOf = ({ id }: Readonly<TopicReady["items"][number]>) => [id];

export function TopicItemsSection({
  state,
  loadMore,
}: Readonly<{ state: TopicReady; loadMore: () => boolean }>) {
  const items = useShownRows(state.items, itemOf);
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
      <ol ref={list} role="list" className="ti-list" data-topic={tagHue(state.topic.key)}>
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
