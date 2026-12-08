import { type RefObject, useId, useLayoutEffect } from "react";

import { DEFAULTS } from "../../design/system/settings.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { PANEL_CLASS, type PanelRefs } from "./panel-dom.ts";
import { PanelHead } from "./PanelHead.tsx";
import { SettingsRows } from "./SettingsRows.tsx";
import { LOOK_MARK, LOOK_SETTINGS_LABEL, RESET_LABEL, RESET_NOTE } from "./text.ts";
import { type PanelState, usePanel } from "./use-panel.ts";
import type { Look } from "./use-root.ts";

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

function Footer({ noteId, reset }: Readonly<{ noteId: string; reset: () => void }>) {
  return (
    <div className="st-foot">
      <button
        type="button"
        className="btn st-reset"
        data-focus-key="reset"
        aria-describedby={noteId}
        onClick={reset}
      >
        {RESET_LABEL}
      </button>
      <p className="st-foot-note" id={noteId}>
        {RESET_NOTE}
      </p>
    </div>
  );
}

function useHeldPlace(
  held: boolean,
  { opener, panel }: PanelRefs,
  masthead: RefObject<HTMLDivElement | null> | undefined,
) {
  useLayoutEffect(() => {
    const dialog = panel.current;
    const button = opener.current;
    const box = masthead?.current;

    if (!held || dialog === null || button === null || !box) return NOTHING;

    const end = box.getBoundingClientRect().right - button.getBoundingClientRect().right;

    dialog.style.setProperty("--pop-end", `${String(end)}px`);

    return () => {
      dialog.style.removeProperty("--pop-end");
    };
  }, [held, opener, panel, masthead]);
}

export function LookPanel({
  look,
  panel: state,
  masthead,
}: Readonly<{ look: Look; panel: PanelState; masthead?: RefObject<HTMLDivElement | null> }>) {
  const { settings, themeNote, fontPick, narrow: modal, pick: choose, reset } = look;
  const idBase = useId();
  const panelId = `${idBase}-panel`;
  const titleId = `${idBase}-title`;
  const { open, toggle, closeToOpener, opener, panel } = usePanel(modal, state);

  useHeldPlace(open && !modal, { opener, panel }, masthead);

  return (
    <div className="pop-anchor">
      <LookButton opener={opener} open={open} controls={panelId} toggle={toggle} />
      {open ? (
        <dialog
          ref={panel}
          id={panelId}
          className={masthead ? `${PANEL_CLASS} st-held` : PANEL_CLASS}
          aria-labelledby={titleId}
          data-font={DEFAULTS.font}
        >
          <PanelHead
            modal={modal}
            titleId={titleId}
            title={LOOK_SETTINGS_LABEL}
            close={closeToOpener}
          />
          <div className="st-body">
            <SettingsRows
              settings={settings}
              fontPick={fontPick}
              themeNote={themeNote}
              idBase={idBase}
              choose={choose}
            />
          </div>
          <Footer noteId={`${idBase}-reset-note`} reset={reset} />
        </dialog>
      ) : null}
    </div>
  );
}
