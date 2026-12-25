import { useId } from "react";
import type { RefObject } from "react";

import { STYLE } from "../../../design/system/settings-table.ts";
import { LOOK_MARK, LOOK_SETTINGS_LABEL } from "../base/text.ts";
import { PANEL_CLASS } from "../kit/panel-dom.ts";
import { PanelHead } from "../kit/PanelHead.tsx";
import { usePanel } from "../kit/use-panel.ts";
import type { PanelState } from "../kit/use-panel.ts";
import type { Look } from "./look.ts";
import { LookChoices, ResetLook } from "./LookChoices.tsx";
import { StyleTiles } from "./StyleTiles.tsx";

function LookButton({
  opener,
  open,
  controls,
  toggle,
}: Readonly<{
  opener: RefObject<HTMLButtonElement | null>;
  open: boolean;
  controls: string;
  toggle: () => void;
}>) {
  return (
    <button
      ref={opener}
      type="button"
      className="btn look-btn"
      aria-label={LOOK_SETTINGS_LABEL}
      aria-expanded={open}
      aria-controls={controls}
      onClick={toggle}
    >
      <span className="look-mark" aria-hidden="true">
        {LOOK_MARK}
      </span>
    </button>
  );
}

export function LookPanel({
  look,
  panel: state,
  masthead,
}: Readonly<{ look: Look; panel: PanelState; masthead?: RefObject<HTMLDivElement | null> }>) {
  const idBase = useId();
  const panelId = `${idBase}-panel`;
  const titleId = `${idBase}-title`;
  const { open, modal, toggle, closeToOpener, opener, panel } = usePanel(
    look.narrow,
    state,
    masthead,
  );

  return (
    <div className="pop-anchor">
      <LookButton opener={opener} open={open} controls={panelId} toggle={toggle} />
      {open ? (
        <dialog
          ref={panel}
          id={panelId}
          className={masthead ? `${PANEL_CLASS} st-held` : PANEL_CLASS}
          aria-labelledby={titleId}
        >
          <PanelHead
            modal={modal}
            titleId={titleId}
            title={LOOK_SETTINGS_LABEL}
            close={closeToOpener}
          />
          <div className="st-body">
            <StyleTiles look={look} labelId={`${idBase}-${STYLE.key}`} />
            <LookChoices look={look} idBase={idBase} />
          </div>
          <div className="st-foot">
            <ResetLook look={look} idBase={idBase} />
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
