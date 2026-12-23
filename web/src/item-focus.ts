import { useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { itemIdOf, itemPath } from "../../src/core/contract/item-path.ts";

type Pane = Readonly<RefObject<HTMLElement | null>>;

export function focusItemLink(pane: Pane, id: number): boolean {
  const link = pane.current?.querySelector<HTMLElement>(`a[href="${itemPath(id)}"]`) ?? null;

  link?.focus({ preventScroll: true });

  return link !== null;
}

export function useKeptItemFocus(pane: Pane) {
  const held = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (held.current !== null && document.activeElement === document.body) {
      focusItemLink(pane, held.current);
    }
  });

  return useMemo(
    () => ({
      onFocus: ({ target }: Readonly<Pick<Event, "target">>) => {
        held.current = target instanceof HTMLAnchorElement ? itemIdOf(target.pathname) : null;
      },
      onBlur: () => {
        held.current = null;
      },
    }),
    [],
  );
}
