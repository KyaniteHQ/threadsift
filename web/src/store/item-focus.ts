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

export function focusPage(): void {
  const start =
    document.querySelector<HTMLElement>(".reader-slot .rd-title") ??
    document.querySelector<HTMLElement>(".pg h1, main");

  start?.focus();
}

export function focusKeptItem(id: number): void {
  const link = itemLink(document.querySelector("main:not([inert] main, .reader)"), id);

  if (link === null) focusPage();
  else link.focus();
}

export function focusLinkNear(row: Element): void {
  const page = row.closest<HTMLElement>("main");
  const links = Array.from(page?.querySelectorAll<HTMLElement>(".it-open") ?? []);
  const next = links.find(
    (link) => (row.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );

  (next ?? links.at(-1) ?? page)?.focus({ preventScroll: true });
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
