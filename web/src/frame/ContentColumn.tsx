import type { ReactNode } from "react";

import { CONTENT_CLASS, GRID_CLASS } from "./layout-class.ts";

export function ContentColumn({
  className = "",
  children,
}: Readonly<{ className?: string; children: ReactNode }>) {
  return (
    <div className={GRID_CLASS}>
      <div className={`min-w-0 ${CONTENT_CLASS} ${className}`}>{children}</div>
    </div>
  );
}
