import type { ReactNode } from "react";

import { LibraryStoreContext, useNewLibraryStore } from "./library-store.ts";
import { OpenProposalsProvider } from "./OpenProposals.tsx";
import { ShellContext } from "./shell-context.ts";
import type { Shell } from "./shell-context.ts";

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
