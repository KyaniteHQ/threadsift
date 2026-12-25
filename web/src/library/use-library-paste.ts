import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { usePaste } from "../paste/use-paste.ts";
import type { LibraryView } from "./use-library-view.ts";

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
  const paste = usePaste({
    save: actions.saveAndShow,
    focusOnMount,
    items: library.held,
    queue: actions.queue,
    open: reader.open,
    toCard: null,
  });

  useFollowedField(paste.field, empty, paste.value !== "");

  return paste;
}
