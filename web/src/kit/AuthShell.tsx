import type { ReactNode, Ref } from "react";

import { PAGE_TITLE_CLASS } from "./title-class.ts";
import { Wordmark } from "./Wordmark.tsx";

export function DoorTitle({
  id,
  ref,
  children,
}: Readonly<{ id?: string; ref?: Ref<HTMLHeadingElement> | undefined; children: string }>) {
  return (
    <h1
      id={id}
      ref={ref}
      tabIndex={-1}
      data-topic="0"
      className={`${PAGE_TITLE_CLASS} mb-4 text-balance`}
    >
      <span className="bg-(image:--stroke) box-decoration-clone bg-size-[100%_0.24em] bg-bottom bg-no-repeat">
        {children}
      </span>
    </h1>
  );
}

export function AuthShell({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto text-body">
      <main className="mx-auto grid min-h-full w-full max-w-door grid-cols-[minmax(0,1fr)] content-center gap-10 px-5 py-12">
        <p className="font-display text-brand leading-none font-heading tracking-display">
          <Wordmark />
        </p>
        <div>{children}</div>
      </main>
    </div>
  );
}
