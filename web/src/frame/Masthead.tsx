import { useRef } from "react";
import type { ReactNode } from "react";

import { OwnerOnly } from "../data/database-context.ts";
import { useMastheadPanels } from "../kit/use-panel.ts";
import { MastheadBrand } from "../kit/Wordmark.tsx";
import { LookPanel } from "../look/LookPanel.tsx";
import { PagesMenu } from "./PagesMenu.tsx";
import { PrimaryNav } from "./PrimaryNav.tsx";
import { useShell } from "./shell-context.ts";
import { useCompactMasthead } from "./use-masthead-fit.ts";

export function Masthead({
  inert = false,
  hidden = false,
  startOver,
  children = null,
}: Readonly<{
  inert?: boolean;
  hidden?: boolean;
  startOver?: () => void;
  children?: ReactNode;
}>) {
  const { look, screen } = useShell();
  const bar = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const compact = useCompactMasthead(bar, look.narrow);
  const band = look.narrow ? "narrow" : "wide";
  const panels = useMastheadPanels(inert ? null : `${screen} ${band}`);

  return (
    <>
      <header className="masthead" inert={inert} data-covered={hidden || undefined}>
        <div ref={bar} className="mh-row" data-compact={compact || undefined}>
          <MastheadBrand home={screen === "library"} startOver={startOver} />
          <PrimaryNav className="mh-nav" />
          {children}
          <div ref={end} className="mh-end">
            {look.narrow || screen === "settings" ? null : (
              <LookPanel look={look} panel={panels.look} masthead={end} />
            )}
            <OwnerOnly>
              <PagesMenu menu={panels.menu} />
            </OwnerOnly>
          </div>
        </div>
      </header>
      {compact ? <PrimaryNav className="mh-tabs" inert={inert} /> : null}
    </>
  );
}
