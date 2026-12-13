import { createContext, use, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { ConfigHome } from "../../src/core/contract/access-contract.ts";
import type { Observation } from "./database-storage.ts";
import { provided } from "./provided.ts";
import { hasLibrary } from "./session-state.ts";
import type { View } from "./session-state.ts";

export type Publish = (switching: () => boolean) => boolean;

export interface SignedInDatabase {
  readonly demo: boolean;
  readonly name: string;
  readonly noItems: boolean;
  readonly spentResetCodeIn: ConfigHome | null;
  readonly mount: number;
  readonly recheck: () => void;
  readonly adopt: (observed: Readonly<Observation>, publish: Publish) => Promise<boolean>;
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

export function useLoadedDatabase(): string {
  const current = useDatabase();
  const [loaded] = useState(current);

  return loaded;
}

export function useSessionDatabase(
  { view, mount }: Readonly<{ view: View; mount: number }>,
  { recheck, adopt }: Readonly<Pick<SignedInDatabase, "recheck" | "adopt">>,
): SignedInDatabase | null {
  const session = hasLibrary(view) ? view : null;
  return useMemo(
    (): SignedInDatabase | null =>
      session === null
        ? null
        : {
            name: session.database,
            mount,
            demo: session.state === "demo",
            recheck,
            adopt,
            noItems: session.noItems,
            spentResetCodeIn: session.state === "signed-in" ? session.spentResetCodeIn : null,
          },
    [session, mount, recheck, adopt],
  );
}

export function OwnerOnly({
  children,
  fallback = null,
}: Readonly<{ children: ReactNode; fallback?: ReactNode }>) {
  const demo = useDemoMode();
  return demo ? fallback : children;
}
