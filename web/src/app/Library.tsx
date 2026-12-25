import { titleOf } from "../frame/screens.ts";
import { LibraryMasthead } from "../library/LibraryMasthead.tsx";
import { LibraryPage } from "../library/LibraryPage.tsx";
import { LibraryPaste } from "../library/LibraryPaste.tsx";
import { LoadingLibrary } from "../library/LoadingLibrary.tsx";
import { useLibraryView } from "../library/use-library-view.ts";
import type { LibraryContentProps } from "../library/use-library-view.ts";
import { ReaderPane } from "../reader/ReaderPane.tsx";
import { useEarlyDetail } from "../store/item-detail-early.ts";
import { useLibrary } from "../store/library.ts";
import { useReaderChunk } from "./lazy-pages.tsx";

function LibraryContent(props: LibraryContentProps) {
  const { look, arrived, route } = props;
  const view = useLibraryView(props);
  const { actions, openItem, covered, reader } = view;
  const Reader = useReaderChunk(route.openId);

  return (
    <LibraryPaste view={view} focusOnMount={arrived}>
      <title>{titleOf("library", openItem?.shownTitle ?? "")}</title>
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
  const library = useLibrary(props.look.settings.sort, props.route.openId !== null);

  useEarlyDetail(props.route.openId);

  return props.look.ready ? <LibraryContent {...props} library={library} /> : <LoadingLibrary />;
}
