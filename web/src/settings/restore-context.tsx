import { createContext, use } from "react";
import type { ReactNode } from "react";

import { provided } from "../base/provided.ts";
import { useRestore } from "./use-restore.ts";

export type RestoreFlow = ReturnType<typeof useRestore>;

const RestoreContext = createContext<RestoreFlow | null>(null);

export function RestoreFlowProvider({ children }: Readonly<{ children: ReactNode }>) {
  const flow = useRestore();

  return <RestoreContext value={flow}>{children}</RestoreContext>;
}

export function useRestoreFlow(): RestoreFlow {
  return provided(use(RestoreContext), "useRestoreFlow");
}
