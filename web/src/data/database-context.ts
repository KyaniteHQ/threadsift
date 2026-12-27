import { createContext, use, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import { provided } from "../base/provided.ts";
import type { Observation } from "./entered-library.ts";
import { hasLibrary } from "./session-state.ts";
import type { SessionFlow } from "./session-state.ts";

export type Publish = (switching: () => boolean) => boolean;

type Viewer = "owner" | "visitor";

export interface LibraryDatabase {
  readonly viewer: Viewer;
  readonly name: string;
  readonly noItems: boolean;
  readonly signIn: string | null;
  readonly spentResetCodeIn: ConfigHome | null;
  readonly mount: number;
  readonly recheck: () => void;
  readonly adopt: (observed: Readonly<Observation>, publish: Publish) => Promise<boolean>;
}

export const DatabaseContext = createContext<LibraryDatabase | null>(null);

export function useLibraryDatabase(): LibraryDatabase {
  return provided(use(DatabaseContext), "useLibraryDatabase");
}

export function useVisitor(): boolean {
  return use(DatabaseContext)?.viewer === "visitor";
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
  { view, mount }: Readonly<Pick<SessionFlow, "view" | "mount">>,
  { recheck, adopt }: Readonly<Pick<LibraryDatabase, "recheck" | "adopt">>,
): LibraryDatabase | null {
  const session = hasLibrary(view) ? view : null;
  return useMemo(
    (): LibraryDatabase | null =>
      session === null
        ? null
        : {
            name: session.database,
            mount,
            viewer: session.state === "demo" ? "visitor" : "owner",
            recheck,
            adopt,
            noItems: session.noItems,
            signIn: session.state === "signed-in" ? (session.signIn ?? null) : null,
            spentResetCodeIn: session.state === "signed-in" ? session.spentResetCodeIn : null,
          },
    [session, mount, recheck, adopt],
  );
}

export function OwnerOnly({
  children,
  fallback = null,
}: Readonly<{ children: ReactNode; fallback?: ReactNode }>) {
  return useVisitor() ? fallback : children;
}
