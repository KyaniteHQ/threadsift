import { createContext, use } from "react";

import { provided } from "./provided.ts";
import type { SignedInState } from "./screens.ts";
import type { Look } from "./use-root.ts";

export type Place = "library" | "today" | "index" | "highlights" | "proposals" | "log";

export interface Shell {
  readonly look: Look;
  readonly screen: SignedInState["name"];
  readonly place: Place | null;
  readonly path: string;
  readonly signedOut: (notice?: string) => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  return provided(use(ShellContext), "useShell");
}
