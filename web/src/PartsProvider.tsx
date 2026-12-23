import { CSPProvider } from "@base-ui/react/csp-provider";
import type { ReactNode } from "react";

export function PartsProvider({ children }: Readonly<{ children: ReactNode }>) {
  return <CSPProvider disableStyleElements>{children}</CSPProvider>;
}
