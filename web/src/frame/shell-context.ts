import { createContext, use } from "react";

import type { PageName } from "../base/pages.ts";
import { provided } from "../base/provided.ts";
import type { Look } from "../look/look.ts";

export interface SignOutRun {
  readonly finish: (notice?: string) => void;
  readonly fail: () => void;
}

export interface SignOutOwner {
  readonly running: boolean;
  readonly start: () => SignOutRun | null;
}

export interface SearchKey {
  readonly wanted: boolean;
  readonly reached: () => void;
}

export interface Shell {
  readonly look: Look;
  readonly screen: PageName;
  readonly path: string;
  readonly signOut: SignOutOwner;
  readonly announce: (text: string) => void;
  readonly searchKey: SearchKey;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  return provided(use(ShellContext), "useShell");
}
