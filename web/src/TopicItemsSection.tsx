import { useState } from "react";
import type { RefObject } from "react";

import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult } from "./filters.ts";
import { LoadMore } from "./LoadMore.tsx";
import { PageItemRow } from "./PageItemRow.tsx";
import { TOPIC_SORT_LABEL } from "./text.ts";
import { TOPIC_PAGE, itemsLabel } from "./topic-text.ts";
import { useShownRows } from "./use-hidden.ts";
import { useLoadMoreFocus } from "./use-load-more-focus.ts";
import type { TopicReady } from "./use-topic-page.ts";

type Items = TopicReady["items"];

function ItemList({
  state,
  items,
  list,
}: Readonly<{ state: TopicReady; items: Items; list: RefObject<HTMLOListElement | null> }>) {
  const [now] = useState(Date.now);
  const listed = state.overview.text !== null;

  if (isEmptyResult(items.length, state.next)) {
    return <EmptyState heading={TOPIC_PAGE.emptyHeading} line={TOPIC_PAGE.emptyLine} />;
  }

  return (
    <ol ref={list} role="list" className="rl-list">
      {items.map((item) => (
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

const itemOf = ({ id }: Readonly<Items[number]>) => [id];

export function TopicItemsSection({
  state,
  loadMore,
}: Readonly<{ state: TopicReady; loadMore: () => boolean }>) {
  const items = useShownRows(state.items, itemOf);
  const { list, more } = useLoadMoreFocus(loadMore, {
    count: items.length,
    more: state.more,
  });

  return (
    <section className="rl-items">
      <header className="list-head">
        <h2 className="results">{itemsLabel(state.topic.itemCount)}</h2>
        <p className="label">{TOPIC_SORT_LABEL}</p>
      </header>
      <ItemList state={state} items={items} list={list} />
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
