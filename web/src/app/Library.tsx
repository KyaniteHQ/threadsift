import { titleOf } from "../frame/screens.ts";
import { LibraryPage, LoadingLibrary } from "../library/LibraryPage.tsx";
import { useLibraryView } from "../library/use-library-view.ts";
import type { LibraryContentProps } from "../library/use-library-view.ts";
import { ReaderPane } from "../reader/ReaderPane.tsx";
import { useDetailAhead, useLibrary } from "../store/library.ts";
import { useReaderChunk } from "./lazy-pages.tsx";

function LibraryContent(props: LibraryContentProps) {
  const { look, arrived, route } = props;
  const view = useLibraryView(props);
  const { actions, openItem, covered, reader } = view;
  const Reader = useReaderChunk(route.openId);

  return (
    <>
      <title>{titleOf(openItem?.shownTitle ?? "")}</title>
      <LibraryPage view={view} look={look} arrived={arrived} />
      {covered ? (
        <ReaderPane
          reader={Reader}
          item={openItem}
          controls={reader.controls}
          look={look}
          tryAgain={actions.retryOpened}
          failed={actions.lookupFailed}
          lookAgain={actions.lookAgain}
        />
      ) : null}
    </>
  );
}

export function Library(props: Omit<LibraryContentProps, "library">) {
  const library = useLibrary();

  useDetailAhead(props.route.openId);

  return props.look.ready ? <LibraryContent {...props} library={library} /> : <LoadingLibrary />;
}
