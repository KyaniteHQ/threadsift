import { useCallback } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import type { Attention } from "./ItemRow.tsx";
import { scrollAndFocus } from "./jump-to-comments.ts";
import type { Writes } from "./library.ts";
import type { ListState } from "./list-state.ts";
import type { Shortcut } from "./reader-shortcuts.ts";
import type { Route } from "./routing.ts";
import { useAutoOpen } from "./use-auto-open.ts";
import { useLibraryKeys } from "./use-library-keys.ts";
import { useReaderControls } from "./use-reader-controls.ts";
import type { ReaderState } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

function jumpTo(root: RefObject<HTMLDivElement | null>, shortcut: Shortcut): boolean {
  const target = root.current?.querySelector<HTMLElement>(
    `.reader-slot [aria-keyshortcuts~="${shortcut}"]`,
  );

  if (target === null || target === undefined) return false;

  scrollAndFocus(target, "nearest");

  return true;
}

function useKeyActions({
  list,
  openId,
  covered,
  arrows,
  held,
  reader,
  focusSearch,
  root,
}: Readonly<{
  list: ListState;
  openId: number | null;
  covered: boolean;
  arrows: boolean;
  held: boolean;
  reader: ReaderState;
  focusSearch: () => void;
  root: RefObject<HTMLDivElement | null>;
}>) {
  useLibraryKeys({
    openId: held ? null : openId,
    covered,
    arrows,
    step: held ? NOTHING : reader.step,
    toggle: (id: number) => {
      const item = list.known.find((each: Readonly<Item>) => each.id === id);

      if (item !== undefined) reader.toggleRead(item);
    },
    close: held ? NOTHING : reader.close,
    focusSearch,
    jump: (shortcut) => !held && jumpTo(root, shortcut),
  });
}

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

export interface ReaderSide {
  readonly reader: ReaderState;
  readonly leaveSearch: () => void;
}

export function useReaderSide({
  list,
  look,
  route,
  writes,
  attend,
  root,
  focusSearch,
  covered,
  held,
  reveal,
}: Readonly<{
  list: ListState;
  look: Look;
  route: Route;
  writes: Writes;
  attend: (attention: Attention) => void;
  root: RefObject<HTMLDivElement | null>;
  focusSearch: () => void;
  covered: boolean;
  held: boolean;
  reveal: () => void;
}>): ReaderSide {
  const dom = useLibraryDom(root);
  const reader = useRevealingReader(
    useReaderControls({ list, route, look, attend, writes, dom }),
    reveal,
  );
  const { path, openId, replace } = route;

  useAutoOpen({ list, path, openId, replace, wide: look.reader === "pane", attend });

  const leaveSearch = useCallback(() => {
    if (openId === null || held) root.current?.querySelector<HTMLElement>(".list")?.focus();
    else attend({ id: openId, focus: true });
  }, [attend, held, openId, root]);

  useKeyActions({
    list,
    openId,
    covered,
    arrows: look.settings.layout === "grid",
    held,
    reader,
    focusSearch,
    root,
  });

  return { reader, leaveSearch };
}
