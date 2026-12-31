import { useCallback } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { scrollToTop } from "../base/reveal.ts";
import { usePaste } from "../paste/use-paste.ts";
import type { SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import type { LibraryView } from "./use-library-view.ts";
import { useWaitingLinks } from "./use-waiting-links.ts";

export function useLibraryPaste(
  { actions, library, reader, listPane }: LibraryView,
  focusOnMount: boolean,
) {
  const { queue, enqueue, save: saveTarget } = actions;
  const { chosen } = library;
  const { items } = useLibraryStore();
  const navigate = useNavigate();
  const waiting = useWaitingLinks();
  const { reload } = waiting;

  const save = useCallback(
    (target: SaveTarget) =>
      target.kind === "digest" ? saveTarget(target) : saveTarget(target).finally(reload),
    [reload, saveTarget],
  );

  const landed = useCallback(() => {
    reload();
    items.reload();
  }, [items, reload]);

  const added = useCallback(() => {
    if (chosen.topic !== null) navigate(LIBRARY_PATH);
    if (listPane.current !== null) scrollToTop(listPane.current);
  }, [chosen.topic, listPane, navigate]);

  const paste = usePaste({ save, focusOnMount, queue, open: reader.open, added, landed });

  return { paste, waiting, send: enqueue };
}

export type LibraryLinks = Readonly<ReturnType<typeof useLibraryPaste>>;
