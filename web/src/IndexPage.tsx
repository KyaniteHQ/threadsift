import { EmptyState } from "./EmptyState.tsx";
import { INDEX_PAGE } from "./index-text.ts";
import { IndexRow } from "./IndexRow.tsx";
import { ListPage, ListRows } from "./ListPage.tsx";
import { LoadingIndex } from "./LoadingPages.tsx";
import { useShell } from "./shell-context.ts";
import { stylePartsOf } from "./style-parts.ts";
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
