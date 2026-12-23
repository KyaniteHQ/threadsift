import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { InternalLink } from "./InternalLink.tsx";
import { Masthead } from "./Masthead.tsx";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { useShell } from "./shell-context.ts";

interface Back {
  readonly to: string;
  readonly label: ReactNode;
}

function PageHead({
  title,
  ready,
  back,
  titleHidden,
}: Readonly<{ title: string; ready: boolean; back: Back | undefined; titleHidden: boolean }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (ready && document.querySelector(PANEL_SELECTOR) === null) heading.current?.focus();
  }, [ready]);

  return (
    <div className="pg-head">
      {back === undefined ? null : (
        <InternalLink className="fl-link pg-back inline-flex items-center gap-s2" to={back.to}>
          {back.label}
        </InternalLink>
      )}
      <h1 ref={heading} className={titleHidden ? "vh" : "pg-title"} tabIndex={-1}>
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
  back,
  titleHidden = false,
  column = "page",
  children,
}: Readonly<{
  title: string;
  ready?: boolean;
  back?: Back | undefined;
  titleHidden?: boolean;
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
        <PageHead title={title} ready={ready} back={back} titleHidden={titleHidden} />
        {children}
      </div>
    </>
  );
}
