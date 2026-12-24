import { vi } from "vitest";

import type { Item } from "../src/core/contract/item-wire.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/library-store.ts";
import { NavigateContext, RouteContext } from "../web/src/navigate-context.ts";
import { startRoute } from "../web/src/route-state.ts";
import { useRouting } from "../web/src/routing.ts";
import { usePagePaste } from "../web/src/use-page-paste.ts";
import { useShownCard } from "../web/src/use-shown-card.ts";
import { SIGNED_IN, giveWindow } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

interface Tab {
  readonly route: ReturnType<typeof useRouting>;
  readonly store: ReturnType<typeof useNewLibraryStore>;
}

type Paste = ReturnType<typeof usePagePaste>;

type Card = ReturnType<typeof useShownCard>["shown"];

export const pasteDrawn = vi.fn<(paste: Paste) => void>();

export const tabDrawn = vi.fn<(tab: Tab) => void>();

export const cardDrawn = vi.fn<(card: Card) => void>();

function OtherPage() {
  const paste = usePagePaste();

  useLayoutEffect(() => {
    pasteDrawn(paste);
  });

  return null;
}

function LibraryPage({ items }: Readonly<{ items: ReadonlyArray<Item> }>) {
  const { shown } = useShownCard(items);

  useLayoutEffect(() => {
    cardDrawn(shown);
  });

  return null;
}

function Pages({
  entered,
  items,
}: Readonly<{ entered: Parameters<typeof useRouting>[0]; items: ReadonlyArray<Item> }>) {
  const route = useRouting(entered);
  const store = useNewLibraryStore();

  useLayoutEffect(() => {
    tabDrawn({ route, store });
  });

  return createElement(
    NavigateContext,
    { value: route.navigate },
    createElement(
      RouteContext,
      { value: route },
      createElement(
        LibraryStoreContext,
        { value: store },
        route.path === "/" ? createElement(LibraryPage, { items }) : createElement(OtherPage),
      ),
    ),
  );
}

export function tabAt(address: string, items: ReadonlyArray<Item>) {
  const { state } = startRoute({ address, back: null, at: 0 });

  giveWindow("history", { pushState: vi.fn<() => void>(), replaceState: vi.fn<() => void>() });

  return createElement(
    DatabaseContext,
    { value: SIGNED_IN },
    createElement(Pages, { entered: state, items }),
  );
}
