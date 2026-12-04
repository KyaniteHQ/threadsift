import { useMemo } from "react";

import { Announcement } from "./Announcement.tsx";
import { useReaderChunk } from "./lazy-pages.tsx";
import { ListColumn } from "./ListColumn.tsx";
import { Masthead } from "./Masthead.tsx";
import { useListPanes } from "./PaneSplit.tsx";
import { ReaderPane } from "./ReaderPane.tsx";
import type { Route } from "./routing.ts";
import { SkipButton } from "./SkipButton.tsx";
import { useLibraryView } from "./use-library-view.ts";
import type { Look } from "./use-root.ts";

interface LibraryProps {
  readonly look: Look;
  readonly arrived: boolean;
  readonly route: Route;
}

export function Library({ look, arrived, route }: LibraryProps) {
  const view = useLibraryView(look, route, arrived);
  const { root, counts, openItem, covered, side } = view;

  const paged = covered && look.reader === "page";
  const classes = ["lib", ...(view.empty ? ["is-empty"] : []), ...(paged ? ["covered"] : [])];

  const hasReader =
    counts !== null && counts.total > 0 && (look.reader === "pane" || openItem !== null);

  const sheetOpen = hasReader && openItem !== null && look.reader === "sheet";
  const { steps, step, close } = side.reader;
  const nav = useMemo(() => ({ steps, step, close }), [steps, step, close]);
  const waiting = arrived && view.library.list.status === "loading" && counts === null;
  const panes = useListPanes(root, look, hasReader, !waiting);

  const reader = useReaderChunk(route.openId, hasReader && look.reader === "pane");

  return (
    <>
      <SkipButton pane={view.listPane} inert={covered} />
      <Masthead inert={covered} hidden={paged} />
      {waiting ? null : (
        <div ref={root} className={classes.join(" ")}>
          <ListColumn
            view={view}
            look={look}
            arrived={arrived}
            openId={route.openId}
            panes={panes}
          />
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
      )}
    </>
  );
}
