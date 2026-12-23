import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { Books } from "./Books.tsx";
import { HelpTip } from "./HelpTip.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { Masthead } from "./Masthead.tsx";
import { PagePaste } from "./PagePaste.tsx";
import { useShell } from "./shell-context.ts";
import { tagHue } from "./tag-hue.ts";
import { useArrivalFocus } from "./use-arrival-focus.ts";

interface Back {
  readonly to: string;
  readonly label: ReactNode;
}

interface Head {
  readonly title: string;
  readonly titleHidden?: boolean;
  readonly ready?: boolean;
  readonly back?: Back | undefined;
  readonly help?: string | undefined;
  readonly topicKey?: string | undefined;
}

export function PageHead({
  title,
  titleHidden = false,
  ready = true,
  back,
  help,
  topicKey,
  children = null,
}: Readonly<Head & { children?: ReactNode }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useArrivalFocus(heading, ready);

  return (
    <div className="pg-head" data-topic={topicKey === undefined ? undefined : tagHue(topicKey)}>
      {back === undefined ? null : (
        <InternalLink className="fl-link pg-back inline-flex items-center gap-s2" to={back.to}>
          {back.label}
        </InternalLink>
      )}
      <div className={titleHidden ? "vh" : "pg-name"}>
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
      <Masthead>{column === "settings" ? null : <PagePaste />}</Masthead>
      <div className="pg" data-column={column}>
        {children}
        {column === "notice" ? <Books /> : null}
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
