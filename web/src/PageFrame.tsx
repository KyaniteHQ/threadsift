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
  readonly lead?: ReactNode;
}

function PageHead({ title, ready = true, help, topicKey, lead = null }: Head) {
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
      {lead}
    </div>
  );
}

function useShownLook(ready: boolean): boolean {
  const [shown, setShown] = useState(ready);

  if (ready && !shown) setShown(true);

  return ready || shown;
}

export function PageFrame({
  column = "page",
  children,
  ...head
}: Readonly<Head & { column?: "page" | "settings" | "notice"; children: ReactNode }>) {
  const { look } = useShell();
  const shown = useShownLook(look.ready);

  if (!shown) return null;

  return (
    <>
      <Masthead />
      <div className="pg" data-column={column}>
        <PageHead {...head} />
        {children}
        {column === "notice" ? <Shelf /> : null}
      </div>
    </>
  );
}
