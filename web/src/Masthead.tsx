import { useRef } from "react";

import { useVisitor } from "./database-context.ts";
import { LookPanel } from "./LookPanel.tsx";
import { OwnerMenu } from "./OwnerMenu.tsx";
import { PrimaryNav } from "./PrimaryNav.tsx";
import { useShell } from "./shell-context.ts";
import { useCompactMasthead } from "./use-masthead-fit.ts";
import { useMastheadPanels } from "./use-panel.ts";
import { MastheadBrand } from "./Wordmark.tsx";

export function Masthead({
  inert = false,
  hidden = false,
}: Readonly<{ inert?: boolean; hidden?: boolean }>) {
  const visitor = useVisitor();
  const shell = useShell();
  const { look, screen, place, path } = shell;
  const bar = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const compact = useCompactMasthead(bar, look.narrow);
  const panels = useMastheadPanels(inert ? null : screen);

  return (
    <header className="masthead" inert={inert} data-covered={hidden || undefined}>
      <div ref={bar} className="mh-row" data-compact={compact || undefined}>
        <MastheadBrand home={place === "library"} />
        <PrimaryNav place={place} path={path} className="mh-nav" />
        <div ref={end} className="mh-end">
          <LookPanel look={look} panel={panels.look} masthead={end} />
          {!visitor || compact ? (
            <OwnerMenu shell={shell} compact={compact} panel={panels.menu} />
          ) : null}
        </div>
      </div>
    </header>
  );
}
