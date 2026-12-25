import type { ReactNode } from "react";

import { LibraryStoreContext, useNewLibraryStore } from "../data/library-store.ts";
import { OpenProposalsProvider } from "../frame/OpenProposals.tsx";
import { ShellContext } from "../frame/shell-context.ts";
import type { Shell } from "../frame/shell-context.ts";

export function LibraryProviders({
  shell,
  children,
}: Readonly<{ shell: Shell; children: ReactNode }>) {
  const store = useNewLibraryStore();

  return (
    <ShellContext value={shell}>
      <LibraryStoreContext value={store}>
        <OpenProposalsProvider>{children}</OpenProposalsProvider>
      </LibraryStoreContext>
    </ShellContext>
  );
}
