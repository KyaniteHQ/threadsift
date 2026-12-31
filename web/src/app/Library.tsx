import { isSearching } from "../base/filters.ts";
import { useOnceReady } from "../base/use-once-ready.ts";
import { titleOf } from "../frame/screens.ts";
import { LibraryMasthead } from "../library/LibraryMasthead.tsx";
import { LibraryPage } from "../library/LibraryPage.tsx";
import { LibraryPaste } from "../library/LibraryPaste.tsx";
import { LoadingLibrary } from "../library/LoadingLibrary.tsx";
import { useLibraryView } from "../library/use-library-view.ts";
import type { LibraryContentProps } from "../library/use-library-view.ts";
import { useNoticesSettled } from "../library/use-notices-settled.ts";
import { ReaderPane } from "../reader/ReaderPane.tsx";
import { useDetailAhead, useLibrary } from "../store/library.ts";
import { useReaderChunk } from "./lazy-pages.tsx";

function LibraryContent(props: LibraryContentProps) {
  const { look, arrived, route } = props;
  const view = useLibraryView(props);
  const { actions, openItem, covered, reader } = view;
  const Reader = useReaderChunk(route.openId);

  return (
    <LibraryPaste view={view} focusOnMount={arrived}>
      <title>{titleOf(openItem?.shownTitle ?? "")}</title>
      <LibraryMasthead view={view} />
      <LibraryPage view={view} look={look} openId={route.openId} />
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
    </LibraryPaste>
  );
}

export function Library(props: Omit<LibraryContentProps, "library">) {
  const library = useLibrary(props.look.settings.sort);

  useDetailAhead(props.route.openId);

  const { openId } = props.route;
  const noticesDrawn = openId === null && !isSearching(library.filters);
  const settled = useNoticesSettled();
  const ready = useOnceReady(props.look.ready && (settled || !noticesDrawn));

  return ready ? <LibraryContent {...props} library={library} /> : <LoadingLibrary />;
}
