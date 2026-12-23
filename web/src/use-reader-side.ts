import { useCallback } from "react";
import type { RefObject } from "react";

import type { Attention } from "./ItemRow.tsx";
import type { Writes } from "./library.ts";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";
import { useAutoOpen } from "./use-auto-open.ts";
import { useReaderControls } from "./use-reader-controls.ts";
import type { ReaderState } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

function useLibraryDom(root: RefObject<HTMLDivElement | null>) {
  const inReader = useCallback(
    () =>
      [...(root.current?.querySelectorAll(".reader-slot, .side-nav") ?? [])].some((part) =>
        part.contains(document.activeElement),
      ),
    [root],
  );

  const appOf = useCallback(() => root.current?.closest(".app") ?? null, [root]);

  return { inReader, appOf };
}

function useRevealingReader(controls: Readonly<ReaderState>, reveal: () => void): ReaderState {
  const { open: openControls } = controls;

  const open = useCallback(
    (id: number) => {
      reveal();
      openControls(id);
    },
    [openControls, reveal],
  );

  return { ...controls, open };
}

export function useReaderSide({
  list,
  look,
  route,
  writes,
  attend,
  root,
  reveal,
}: Readonly<{
  list: ListState;
  look: Look;
  route: Route;
  writes: Writes;
  attend: (attention: Attention) => void;
  root: RefObject<HTMLDivElement | null>;
  reveal: () => void;
}>): ReaderState {
  const dom = useLibraryDom(root);
  const reader = useRevealingReader(
    useReaderControls({ list, route, look, attend, writes, dom }),
    reveal,
  );
  const { path, openId, replace } = route;

  useAutoOpen({ list, path, openId, replace, wide: look.reader === "pane", attend });

  return reader;
}
