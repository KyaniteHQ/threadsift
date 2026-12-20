import { useState } from "react";
import type { RefObject } from "react";

import { EmptyState } from "./EmptyState.tsx";
import { LoadMore } from "./LoadMore.tsx";
import { PageItemRow } from "./PageItemRow.tsx";
import { TOPIC_SORT_LABEL } from "./text.ts";
import { TOPIC_PAGE, itemsLabel } from "./topic-text.ts";
import { useLoadMoreFocus } from "./use-load-more-focus.ts";
import type { TopicReady } from "./use-topic-page.ts";

function ItemList({
  state,
  list,
}: Readonly<{ state: TopicReady; list: RefObject<HTMLOListElement | null> }>) {
  const [now] = useState(Date.now);
  const listed = state.overview.text !== null;

  if (state.items.length === 0) {
    return <EmptyState heading={TOPIC_PAGE.emptyHeading} line={TOPIC_PAGE.emptyLine} />;
  }

  return (
    <ol ref={list} role="list" className="rl-list">
      {state.items.map((item) => (
        <PageItemRow
          key={item.id}
          item={item}
          now={now}
          note={listed && !item.inOverview ? TOPIC_PAGE.notInOverview : null}
        />
      ))}
    </ol>
  );
}

export function TopicItemsSection({
  state,
  loadMore,
}: Readonly<{ state: TopicReady; loadMore: () => boolean }>) {
  const { list, more } = useLoadMoreFocus(loadMore, {
    count: state.items.length,
    more: state.more,
  });

  return (
    <section className="rl-items">
      <header className="list-head">
        <h2 className="results">{itemsLabel(state.topic.itemCount)}</h2>
        <p className="label">{TOPIC_SORT_LABEL}</p>
      </header>
      <ItemList state={state} list={list} />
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
