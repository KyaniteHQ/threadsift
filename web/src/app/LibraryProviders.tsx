import type { ReactNode } from "react";

import { OpenProposalsProvider } from "../frame/OpenProposals.tsx";
import { ShellContext } from "../frame/shell-context.ts";
import type { Shell } from "../frame/shell-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../store/library-store.ts";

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
