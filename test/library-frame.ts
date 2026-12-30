import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { DatabaseContext } from "../web/src/data/database-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/store/library-store.ts";
import { DATABASE } from "./react-page.ts";

const { createElement } = await import("react");

function Library({ children }: Readonly<{ children: ReactNode }>) {
  const store = useNewLibraryStore();

  return createElement(
    LibraryStoreContext,
    { value: store },
    createElement(QueryClientProvider, { client: store.client }, children),
  );
}

export const inLibrary = (name: string, children: ReactNode) =>
  createElement(
    DatabaseContext,
    { value: { ...DATABASE, name } },
    createElement(Library, null, children),
  );
