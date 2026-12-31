import { useRef } from "react";
import type { ReactNode } from "react";

import { PAGE_TITLE_CLASS } from "../kit/title-class.ts";
import { useArrivalFocus } from "../kit/use-arrival-focus.ts";
import { ContentColumn } from "./ContentColumn.tsx";
import { PAGE_CLASS, PANE_CLASS } from "./layout-class.ts";
import { PageBar } from "./PageBar.tsx";

export function ContentPage({
  title,
  busy,
  children,
}: Readonly<{ title: string; busy: boolean; children: ReactNode }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useArrivalFocus(heading);

  return (
    <div className={PANE_CLASS}>
      <PageBar />
      <main className={`${PAGE_CLASS} pb-20`} aria-busy={busy}>
        <ContentColumn>
          <h1
            ref={heading}
            className={`${PAGE_TITLE_CLASS} pt-4 pb-2 lg:pt-3 lg:pb-4`}
            tabIndex={-1}
          >
            {title}
          </h1>
        </ContentColumn>
        {children}
      </main>
    </div>
  );
}
