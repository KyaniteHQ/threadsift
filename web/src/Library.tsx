import { useMemo } from "react";

import { Announcement } from "./Announcement.tsx";
import { useReaderChunk } from "./lazy-pages.tsx";
import { ListColumn, LoadingList } from "./ListColumn.tsx";
import { Masthead } from "./Masthead.tsx";
import { useListPanes } from "./PaneSplit.tsx";
import { ReaderPane } from "./ReaderPane.tsx";
import { screenTitle, titleOf } from "./screens.ts";
import { SkipButton } from "./SkipButton.tsx";
import { useLibraryView } from "./use-library-view.ts";
import type { LibraryContentProps } from "./use-library-view.ts";

export function LoadingLibrary() {
  return (
    <>
      <title>{screenTitle("library")}</title>
      <Masthead inert />
      <LoadingList />
    </>
  );
}

export function LibraryContent(props: LibraryContentProps) {
  const { look, arrived, route } = props;
  const view = useLibraryView(props);
  const { root, counts, openItem, covered, side } = view;

  const paged = covered && look.reader === "page";
  const classes = ["lib", ...(view.empty ? ["is-empty"] : []), ...(paged ? ["covered"] : [])];

  const hasReader =
    openItem !== null || (look.reader === "pane" && counts !== null && counts.total > 0);

  const sheetOpen = openItem !== null && look.reader === "sheet";
  const { steps, step, close } = side.reader;
  const nav = useMemo(() => ({ steps, step, close }), [steps, step, close]);
  const panes = useListPanes(root, look, hasReader);

  const reader = useReaderChunk(route.openId, hasReader && look.reader === "pane");

  return (
    <>
      <title>{titleOf("library", openItem?.digestTitle ?? openItem?.title ?? "")}</title>
      <SkipButton pane={view.listPane} inert={covered} />
      <Masthead inert={covered} hidden={paged} />
      <div ref={root} className={classes.join(" ")}>
        <ListColumn view={view} look={look} arrived={arrived} openId={route.openId} panes={panes} />
        {hasReader ? (
          <ReaderPane
            reader={reader}
            item={openItem}
            controls={side.reader.controls}
            nav={nav}
            look={look}
            tryAgain={view.actions.retryOpened}
            announcement={side.reader.announcement}
          />
        ) : null}
        {sheetOpen ? null : <Announcement {...side.reader.announcement} />}
      </div>
    </>
  );
}
