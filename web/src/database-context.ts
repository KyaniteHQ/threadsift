import { createContext, use, useMemo } from "react";
import type { ReactNode } from "react";

import type { ConfigHome } from "../../src/core/contract/access-contract.ts";
import { provided } from "./provided.ts";
import { hasLibrary } from "./session-state.ts";
import type { View } from "./session-state.ts";

export interface SignedInDatabase {
  readonly demo: boolean;
  readonly name: string;
  readonly noItems: boolean;
  readonly spentResetCodeIn: ConfigHome | null;
  readonly recheck: () => void;
}

export const DatabaseContext = createContext<SignedInDatabase | null>(null);

export function useLibraryDatabase(): SignedInDatabase {
  return provided(use(DatabaseContext), "useLibraryDatabase");
}

export function useDemoMode(): boolean {
  return use(DatabaseContext)?.demo === true;
}

export function useDatabase(): string {
  return useLibraryDatabase().name;
}

export function useDatabaseRecheck(): () => void {
  return useLibraryDatabase().recheck;
}

export function useSessionDatabase(view: View, refresh: () => void): SignedInDatabase | null {
  const session = hasLibrary(view) ? view : null;
  return useMemo(
    (): SignedInDatabase | null =>
      session === null
        ? null
        : {
            name: session.database,
            demo: session.state === "demo",
            recheck: refresh,
            noItems: session.noItems,
            spentResetCodeIn: session.state === "signed-in" ? session.spentResetCodeIn : null,
          },
    [session, refresh],
  );
}

export function OwnerOnly({
  children,
  fallback = null,
}: Readonly<{ children: ReactNode; fallback?: ReactNode }>) {
  const demo = useDemoMode();
  return demo ? fallback : children;
}
