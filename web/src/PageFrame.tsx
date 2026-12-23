import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { HelpTip } from "./HelpTip.tsx";
import { Masthead } from "./Masthead.tsx";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { Shelf } from "./Shelf.tsx";
import { useShell } from "./shell-context.ts";
import { tagHue } from "./tag-hue.ts";

interface Head {
  readonly title: string;
  readonly ready?: boolean;
  readonly help?: string | undefined;
  readonly topicKey?: string | undefined;
}

export function PageHead({
  title,
  ready = true,
  help,
  topicKey,
  children = null,
}: Readonly<Head & { children?: ReactNode }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (ready && document.querySelector(PANEL_SELECTOR) === null) heading.current?.focus();
  }, [ready]);

  return (
    <div className="pg-head" data-topic={topicKey === undefined ? undefined : tagHue(topicKey)}>
      <div className="pg-name">
        <h1 ref={heading} className="pg-title" tabIndex={-1}>
          {title}
        </h1>
        {help === undefined ? null : <HelpTip name={title} text={help} />}
      </div>
      {children}
    </div>
  );
}

function useShownLook(ready: boolean): boolean {
  const [shown, setShown] = useState(ready);

  if (ready && !shown) setShown(true);

  return ready || shown;
}

type Column = "page" | "settings" | "notice";

export function Page({ column, children }: Readonly<{ column: Column; children: ReactNode }>) {
  const { look } = useShell();
  const shown = useShownLook(look.ready);

  if (!shown) return null;

  return (
    <>
      <Masthead />
      <div className="pg" data-column={column}>
        {children}
        {column === "notice" ? <Shelf /> : null}
      </div>
    </>
  );
}

export function PageFrame({
  column = "page",
  children,
  ...head
}: Readonly<Head & { column?: Column; children: ReactNode }>) {
  return (
    <Page column={column}>
      <PageHead {...head} />
      {children}
    </Page>
  );
}
