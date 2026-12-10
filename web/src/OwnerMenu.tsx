import { useId } from "react";
import type { RefObject } from "react";

import { OwnerOnly } from "./database-context.ts";
import { Icon } from "./Icon.tsx";
import { OwnerMenuBody } from "./OwnerMenuBody.tsx";
import { PANEL_CLASS } from "./panel-dom.ts";
import { PanelHead } from "./PanelHead.tsx";
import { PrimaryNav } from "./PrimaryNav.tsx";
import type { Shell } from "./shell-context.ts";
import { INSTANCE_LABEL, MENU_LABEL } from "./text.ts";
import { usePanel } from "./use-panel.ts";
import type { PanelState } from "./use-panel.ts";

function OwnerButton({
  opener,
  open,
  controls,
  compact,
  toggle,
}: Readonly<{
  opener: RefObject<HTMLButtonElement | null>;
  open: boolean;
  controls: string;
  compact: boolean;
  toggle: () => void;
}>) {
  return (
    <button
      ref={opener}
      type="button"
      className="btn om-btn"
      aria-label={compact ? MENU_LABEL : undefined}
      aria-expanded={open}
      aria-controls={controls}
      onClick={toggle}
    >
      <span className="om-label">{INSTANCE_LABEL}</span>
      <Icon name="chevron" className="ic ic-s om-chevron" />
      <Icon name="menu" className="ic ic-m om-menu" />
    </button>
  );
}

export function OwnerMenu({
  shell,
  compact,
  panel: state,
}: Readonly<{ shell: Shell; compact: boolean; panel: PanelState }>) {
  const idBase = useId();
  const panelId = `${idBase}-menu`;
  const titleId = `${idBase}-title`;
  const { open, modal, toggle, closeToOpener, dismiss, opener, panel } = usePanel(
    shell.look.narrow,
    state,
  );
  const label = compact ? MENU_LABEL : INSTANCE_LABEL;

  return (
    <div className="pop-anchor">
      <OwnerButton
        opener={opener}
        open={open}
        controls={panelId}
        compact={compact}
        toggle={toggle}
      />
      {open ? (
        <dialog
          ref={panel}
          id={panelId}
          className={`${PANEL_CLASS} om-pop`}
          aria-labelledby={titleId}
        >
          <PanelHead modal={modal} titleId={titleId} title={label} close={closeToOpener} />
          <div className="st-body om-body">
            {compact ? (
              <PrimaryNav
                place={shell.place}
                path={shell.path}
                className="om-nav"
                onFollow={dismiss}
              />
            ) : null}
            <OwnerOnly>
              <OwnerMenuBody shell={shell} follow={dismiss} />
            </OwnerOnly>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
