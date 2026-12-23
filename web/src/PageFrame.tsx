import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { INDEX_PATH } from "./address.ts";
import { InternalLink } from "./InternalLink.tsx";
import { Masthead } from "./Masthead.tsx";
import { useRoute } from "./navigate-context.ts";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { useShell } from "./shell-context.ts";
import { TOPIC_PAGE } from "./topic-text.ts";
import { whenOnPage } from "./when-on-page.ts";

function useArrivalFocus(heading: RefObject<HTMLHeadingElement | null>, ready: boolean): void {
  const { address, opener } = useRoute();
  const [link] = useState(() => (opener?.page === address ? opener.link : null));

  useEffect(() => {
    const element = heading.current;
    const page = element?.closest(".pg") ?? null;

    if (!ready || element === null || page === null) return NOTHING;

    if (document.querySelector(PANEL_SELECTOR) === null) element.focus();

    if (link === null) return NOTHING;

    return whenOnPage(
      page,
      () => page.querySelector<HTMLElement>(`a[href="${CSS.escape(link)}"]`),
      (opened) => {
        if (document.activeElement === element) opened.focus();
      },
    );
  }, [heading, link, ready]);
}

function PageHead({
  title,
  ready,
  backToIndex,
}: Readonly<{ title: string; ready: boolean; backToIndex: boolean }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useArrivalFocus(heading, ready);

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
