import { useEarlyDetail } from "./item-detail-early.ts";
import { useReaderChunk } from "./lazy-pages.tsx";
import { useLibrary } from "./library.ts";
import { ListColumn, LoadingList } from "./ListColumn.tsx";
import { Masthead } from "./Masthead.tsx";
import { useListPanes } from "./PaneSplit.tsx";
import { ReaderPane } from "./ReaderPane.tsx";
import { screenTitle, titleOf } from "./screens.ts";
import { SkipButton } from "./SkipButton.tsx";
import { useLibraryView } from "./use-library-view.ts";
import type { LibraryContentProps } from "./use-library-view.ts";

function LoadingLibrary() {
  return (
    <>
      <title>{screenTitle("library")}</title>
      <Masthead inert />
      <LoadingList />
    </>
  );
}

function LibraryContent(props: LibraryContentProps) {
  const { look, arrived, route } = props;
  const view = useLibraryView(props);
  const { root, actions, openItem, covered, reader } = view;
  const classes = ["lib", ...(view.empty ? ["is-empty"] : []), ...(covered ? ["covered"] : [])];
  const panes = useListPanes(root, look, false);
  const Reader = useReaderChunk(route.openId);

  return (
    <>
      <title>{titleOf("library", openItem?.shownTitle ?? "")}</title>
      <SkipButton pane={view.listPane} inert={covered} />
      <Masthead inert={covered} hidden={covered} />
      <div ref={root} className={classes.join(" ")}>
        <ListColumn view={view} look={look} arrived={arrived} openId={route.openId} panes={panes} />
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
      </div>
    </>
  );
}

export function Library(props: Omit<LibraryContentProps, "library">) {
  const library = useLibrary(props.look.settings.sort);

  useEarlyDetail(props.route.openId);

  return props.look.ready ? <LibraryContent {...props} library={library} /> : <LoadingLibrary />;
}
