import { vi } from "vitest";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { NavigateContext, RouteContext } from "../web/src/base/navigate-context.ts";
import { startRoute } from "../web/src/base/route-state.ts";
import { useRouting } from "../web/src/base/routing.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { Box } from "../web/src/paste/Box.tsx";
import { usePagePaste } from "../web/src/paste/use-page-paste.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/store/library-store.ts";
import { useFilters } from "../web/src/store/use-filters.ts";
import { SIGNED_IN, giveWindow } from "./react-page.ts";

const { createElement, useLayoutEffect, useState } = await import("react");

interface Tab {
  readonly route: ReturnType<typeof useRouting>;
  readonly store: ReturnType<typeof useNewLibraryStore>;
}

type Paste = ReturnType<typeof usePagePaste>;

export const pasteDrawn = vi.fn<(paste: Paste) => void>();

export const tabDrawn = vi.fn<(tab: Tab) => void>();

export const searched = vi.fn<(text: string) => void>();

function OtherPage() {
  const paste = usePagePaste();
  const [text, change] = useState("");
  const search = {
    text,
    change,
    submit: () => {
      searched(text);
    },
  };

  useLayoutEffect(() => {
    pasteDrawn(paste);
  });

  return createElement(Box, { paste, search });
}

function TopicPage() {
  const { searchText: text, search: change } = useFilters();

  return createElement(Box, { paste: usePagePaste(), search: { text, change, submit: NOTHING } });
}

function Pages({ entered }: Readonly<{ entered: Parameters<typeof useRouting>[0] }>) {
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
        route.path === "/highlights"
          ? createElement(OtherPage)
          : route.address === "/"
            ? null
            : createElement(TopicPage),
      ),
    ),
  );
}

export function tabAt(address: string, viewer: "owner" | "visitor" = "owner") {
  const { state } = startRoute({ address, back: null, at: 0 });

  giveWindow("history", { pushState: vi.fn<() => void>(), replaceState: vi.fn<() => void>() });

  return createElement(
    DatabaseContext,
    { value: { ...SIGNED_IN, viewer } },
    createElement(Pages, { entered: state }),
  );
}
