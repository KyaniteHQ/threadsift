import { useCallback, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { usePaste } from "../paste/use-paste.ts";
import type { SaveTarget } from "../store/api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import type { LibraryView } from "./use-library-view.ts";
import { useWaitingLinks } from "./use-waiting-links.ts";

function useFollowedField(
  field: RefObject<HTMLInputElement | null>,
  empty: boolean,
  typed: boolean,
): void {
  const was = useRef(empty);

  useLayoutEffect(() => {
    const moved = was.current !== empty && (was.current || typed);

    if (moved && document.activeElement === document.body) field.current?.focus();

    was.current = empty;
  }, [empty, field, typed]);
}

export function useLibraryPaste(
  { actions, library, reader, empty }: LibraryView,
  focusOnMount: boolean,
) {
  const { enqueue, saveAndShow } = actions;
  const { items } = useLibraryStore();
  const waiting = useWaitingLinks();
  const { reload } = waiting;

  const save = useCallback(
    (target: SaveTarget) =>
      target.kind === "digest" ? saveAndShow(target) : saveAndShow(target).finally(reload),
    [reload, saveAndShow],
  );

  const landed = useCallback(() => {
    reload();
    items.reload();
  }, [items, reload]);

  const paste = usePaste({
    save,
    focusOnMount,
    items: library.held,
    queue: actions.queue,
    open: reader.open,
    toCard: null,
    landed,
  });

  useFollowedField(paste.field, empty, paste.value !== "");

  return { paste, waiting, send: enqueue };
}
