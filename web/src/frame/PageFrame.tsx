import { useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

import { HelpTip } from "../kit/HelpTip.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { useArrivalFocus } from "../kit/use-arrival-focus.ts";
import { PagePaste } from "../paste/PagePaste.tsx";
import { Masthead } from "./Masthead.tsx";
import { useShell } from "./shell-context.ts";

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
  readonly topic?: number | "none" | undefined;
}

export function PageHead({
  title,
  titleHidden = false,
  ready = true,
  back,
  help,
  topic,
  children = null,
}: Readonly<Head & { children?: ReactNode }>) {
  const heading = useRef<HTMLHeadingElement>(null);

  useArrivalFocus(heading, ready);

  return (
    <div className="pg-head" data-topic={topic}>
      {back === undefined ? null : (
        <InternalLink className="fl-link pg-back inline-flex items-center gap-s2 px-0" to={back.to}>
          {back.label}
        </InternalLink>
      )}
      <div className={titleHidden ? "vh" : "pg-name"}>
        <h1 ref={heading} className="pg-title" tabIndex={-1}>
          <bdi>{title}</bdi>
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

export function PageBody({
  column,
  inert = false,
  children,
}: Readonly<{ column: Column; inert?: boolean; children: ReactNode }>) {
  return (
    <div className="pg" data-column={column} inert={inert}>
      {children}
    </div>
  );
}

export function Page({
  column,
  children,
}: Pick<ComponentProps<typeof PageBody>, "column" | "children">) {
  const { look } = useShell();
  const shown = useShownLook(look.ready);

  if (!shown) return null;

  return (
    <>
      <Masthead>{column === "settings" ? null : <PagePaste />}</Masthead>
      <PageBody column={column}>{children}</PageBody>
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
