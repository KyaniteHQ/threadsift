import { LookPanel } from "./LookPanel.tsx";
import { OwnerMenu } from "./OwnerMenu.tsx";
import { PrimaryNav } from "./PrimaryNav.tsx";
import { useShell } from "./shell-context.ts";
import { usePanelState } from "./use-panel.ts";
import { MastheadBrand } from "./Wordmark.tsx";

export function Masthead({
  inert = false,
  hidden = false,
}: Readonly<{ inert?: boolean; hidden?: boolean }>) {
  const shell = useShell();
  const { look, place } = shell;
  const lookPanel = usePanelState();
  const bleed = place === "library" && look.settings.layout === "list";

  return (
    <header
      className="masthead"
      inert={inert}
      data-covered={hidden || undefined}
      data-bleed={bleed || undefined}
    >
      <MastheadBrand home={place === "library"} />
      {look.narrow ? null : <PrimaryNav place={place} className="mh-nav" />}
      <div className="mh-end">
        <LookPanel look={look} panel={lookPanel} />
        <OwnerMenu shell={shell} />
      </div>
    </header>
  );
}
