import { INDEX_PAGE } from "../base/index-text.ts";
import { ListPage, ListRows } from "../frame/ListPage.tsx";
import { LoadingIndex } from "../frame/LoadingPages.tsx";
import { useShell } from "../frame/shell-context.ts";
import { stylePartsOf } from "../frame/style-parts.ts";
import { EmptyState } from "../kit/EmptyState.tsx";
import { IndexRow } from "./IndexRow.tsx";
import { useIndexPage } from "./use-index-page.ts";

export function IndexPage() {
  const source = useIndexPage();
  const { loadMore } = source;
  const { indexPictures } = stylePartsOf(useShell().look);

  return (
    <ListPage source={source} text={INDEX_PAGE} ghost={LoadingIndex}>
      {(state) =>
        state.topics.length === 0 ? (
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
            row=".ix-row"
          >
            <ol role="list" className="ix-list" data-pictures={indexPictures || undefined}>
              {state.topics.map((topic) => (
                <IndexRow key={topic.key} topic={topic} picture={indexPictures} />
              ))}
            </ol>
          </ListRows>
        )
      }
    </ListPage>
  );
}
