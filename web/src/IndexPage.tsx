import { EmptyState } from "./EmptyState.tsx";
import { INDEX_PAGE, indexHeadLabel } from "./index-text.ts";
import { IndexRow } from "./IndexRow.tsx";
import { ListPage, ListRows } from "./ListPage.tsx";
import { useIndexPage } from "./use-index-page.ts";

export function IndexPage() {
  const source = useIndexPage();
  const { state, loadMore } = source;

  return (
    <ListPage source={source} text={INDEX_PAGE}>
      {state.status === "ready" &&
        (state.topics.length === 0 ? (
          <EmptyState
            heading={INDEX_PAGE.emptyHeading}
            line={INDEX_PAGE.emptyLine}
            link="library"
          />
        ) : (
          <ListRows
            ready={state}
            loadMore={loadMore}
            text={INDEX_PAGE}
            count={state.topics.length}
            head={indexHeadLabel(state.total)}
            focus=".rl-open"
          >
            <ol role="list" className="rl-list">
              {state.topics.map((topic) => (
                <IndexRow key={topic.key} topic={topic} />
              ))}
            </ol>
          </ListRows>
        ))}
    </ListPage>
  );
}
