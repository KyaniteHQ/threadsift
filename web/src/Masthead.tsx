import { useRef } from "react";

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
  const shell = useShell();
  const { look, place, path } = shell;
  const bar = useRef<HTMLElement>(null);
  const compact = useCompactMasthead(bar, look.narrow);
  const panels = useMastheadPanels(inert ? null : path);
  const bleed = place === "library" && look.settings.layout === "list";

  return (
    <header
      ref={bar}
      className="masthead"
      inert={inert}
      data-covered={hidden || undefined}
      data-bleed={bleed || undefined}
      data-compact={compact || undefined}
    >
      <MastheadBrand home={place === "library"} />
      <PrimaryNav place={place} path={path} className="mh-nav" />
      <div className="mh-end">
        <LookPanel look={look} panel={panels.look} />
        <OwnerMenu shell={shell} compact={compact} panel={panels.menu} />
      </div>
    </header>
  );
}
