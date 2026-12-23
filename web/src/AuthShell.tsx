import type { ReactNode } from "react";

import { Shelf } from "./Shelf.tsx";
import { Wordmark } from "./Wordmark.tsx";

export function AuthShell({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="door">
      <header className="door-brand">
        <p className="wordmark">
          <Wordmark />
        </p>
      </header>
      <main className="door-form">{children}</main>
      <Shelf />
    </div>
  );
}
