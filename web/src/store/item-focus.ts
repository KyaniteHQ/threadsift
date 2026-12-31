import { useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { itemIdOf, itemPath } from "../../../src/core/contract/item-path.ts";

type Pane = Readonly<RefObject<HTMLElement | null>>;

function itemLink(root: Pick<ParentNode, "querySelector"> | null, id: number): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`a[href="${itemPath(id)}"]`) ?? null;
}

export function focusItemLink(pane: Pane, id: number): boolean {
  const link = itemLink(pane.current, id);

  link?.focus({ preventScroll: true });

  return link !== null;
}

export function focusKeptItem(id: number): void {
  const start =
    itemLink(document.querySelector("main:not([inert] main)"), id) ??
    document.querySelector<HTMLElement>("[data-reader] [data-reader-title]") ??
    document.querySelector<HTMLElement>("main h1, main");

  start?.focus();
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
