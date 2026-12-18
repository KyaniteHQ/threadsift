import { createContext, use } from "react";

import type { NavPage, SignedInState } from "./pages.ts";
import { provided } from "./provided.ts";
import type { Look } from "./use-root.ts";

export interface Shell {
  readonly look: Look;
  readonly screen: SignedInState["name"];
  readonly place: NavPage | null;
  readonly path: string;
  readonly signedOut: (notice?: string) => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  return provided(use(ShellContext), "useShell");
}
