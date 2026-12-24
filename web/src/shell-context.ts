import { createContext, use } from "react";

import type { NavPage, LibraryState } from "./pages.ts";
import { provided } from "./provided.ts";
import type { Look } from "./use-root.ts";

export type StartSignOut = () => (notice?: string) => void;

export interface Shell {
  readonly look: Look;
  readonly screen: LibraryState["name"];
  readonly place: NavPage | null;
  readonly path: string;
  readonly startSignOut: StartSignOut;
  readonly announce: (text: string) => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  return provided(use(ShellContext), "useShell");
}
