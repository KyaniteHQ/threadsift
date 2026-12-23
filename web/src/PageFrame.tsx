import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { INDEX_PATH } from "./address.ts";
import { InternalLink } from "./InternalLink.tsx";
import { Masthead } from "./Masthead.tsx";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { useShell } from "./shell-context.ts";
import { TOPIC_PAGE } from "./topic-text.ts";

function PageHead({
  title,
  ready,
  backToIndex,
}: Readonly<{ title: string; ready: boolean; backToIndex: boolean }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (ready && document.querySelector(PANEL_SELECTOR) === null) heading.current?.focus();
  }, [ready]);

  return (
    <div className="pg-head">
      {backToIndex ? (
        <InternalLink className="fl-link pg-back" to={INDEX_PATH}>
          {TOPIC_PAGE.backToIndex}
        </InternalLink>
      ) : null}
      <h1 ref={heading} className="pg-title" tabIndex={-1}>
        {title}
      </h1>
    </div>
  );
}

function useShownLook(ready: boolean): boolean {
  const [shown, setShown] = useState(ready);

  if (ready && !shown) setShown(true);

  return ready || shown;
}

export function PageFrame({
  title,
  ready = true,
  backToIndex = false,
  column = "page",
  children,
}: Readonly<{
  title: string;
  ready?: boolean;
  backToIndex?: boolean;
  column?: "page" | "settings";
  children: ReactNode;
}>) {
  const { look } = useShell();
  const shown = useShownLook(look.ready);

  if (!shown) return null;

  return (
    <>
      <Masthead />
      <div className="pg" data-column={column}>
        <PageHead title={title} ready={ready} backToIndex={backToIndex} />
        {children}
      </div>
    </>
  );
}
