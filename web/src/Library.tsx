import { useEarlyDetail } from "./item-detail-early.ts";
import { useReaderChunk } from "./lazy-pages.tsx";
import { useLibrary } from "./library.ts";
import { LibraryMasthead } from "./LibraryMasthead.tsx";
import { LibraryPage } from "./LibraryPage.tsx";
import { LibraryPaste } from "./LibraryPaste.tsx";
import { LoadingLibrary } from "./LoadingLibrary.tsx";
import { ReaderPane } from "./ReaderPane.tsx";
import { titleOf } from "./screens.ts";
import { useLibraryView } from "./use-library-view.ts";
import type { LibraryContentProps } from "./use-library-view.ts";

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

  return props.look.ready ? (
    <LibraryContent {...props} library={library} />
  ) : (
    <LoadingLibrary look={props.look} />
  );
}
