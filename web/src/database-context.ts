import { type ReactNode, createContext, use, useCallback, useMemo, useState } from "react";

import { provided } from "./provided.ts";
import { type View, hasLibrary } from "./session-state.ts";

export interface SignedInDatabase {
  readonly demo: boolean;
  readonly name: string;
  readonly empty: boolean;
  readonly setEmpty: (empty: boolean) => void;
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
  const [observed, setObserved] = useState<{ session: typeof session; empty: boolean } | null>(
    null,
  );
  const empty =
    observed !== null && observed.session === session
      ? observed.empty
      : session?.libraryEmpty === true;
  const setEmpty = useCallback(
    (value: boolean) => {
      setObserved({ session, empty: value });
    },
    [session],
  );
  return useMemo(
    (): SignedInDatabase | null =>
      session === null
        ? null
        : {
            name: session.database,
            demo: session.state === "demo",
            recheck: refresh,
            empty,
            setEmpty,
          },
    [session, refresh, empty, setEmpty],
  );
}

export function OwnerOnly({
  children,
  fallback = null,
}: Readonly<{ children: ReactNode; fallback?: ReactNode }>) {
  const demo = useDemoMode();
  return demo ? fallback : children;
}
