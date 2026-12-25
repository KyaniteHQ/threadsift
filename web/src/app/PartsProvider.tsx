import { CSPProvider } from "@base-ui/react/csp-provider";
import { Tooltip } from "@base-ui/react/tooltip";
import type { ReactNode } from "react";

export function PartsProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <CSPProvider disableStyleElements>
      <Tooltip.Provider delay={0}>{children}</Tooltip.Provider>
    </CSPProvider>
  );
}
