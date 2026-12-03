import { type ReactNode, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useFieldAnnouncementsIn } from "./FieldAnnouncer.tsx";
import { Icon } from "./Icon.tsx";
import { watchDismissal } from "./panel-dom.ts";
import { NEXT_ITEM, PREVIOUS_ITEM } from "./reader-text.ts";
import { useModalDialog } from "./use-modal-dialog.ts";

export interface SheetNav {
  readonly steps: Readonly<{ previous: boolean; next: boolean }>;
  readonly step: (direction: 1 | -1) => void;
  readonly close: () => void;
}

const SIDES = {
  previous: {
    direction: -1,
    className: "side-nav side-prev",
    name: PREVIOUS_ITEM,
    keys: "ArrowLeft k",
    icon: "left",
  },
  next: {
    direction: 1,
    className: "side-nav side-next",
    name: NEXT_ITEM,
    keys: "ArrowRight j",
    icon: "right",
  },
} as const;

function SideButton({
  side,
  enabled,
  step,
}: Readonly<{
  side: keyof typeof SIDES;
  enabled: boolean;
  step: (direction: 1 | -1) => void;
}>) {
  const { direction, className, name, keys, icon } = SIDES[side];

  const go = useCallback(() => {
    step(direction);
  }, [direction, step]);

  return (
    <button
      type="button"
      className={className}
      aria-label={name}
      title={name}
      aria-keyshortcuts={keys}
      disabled={!enabled}
      onClick={go}
    >
      <Icon name={icon} className="ic" />
    </button>
  );
}

function useSheet(close: () => void, modal: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);

  useModalDialog(
    dialog,
    close,
    (element, signal, latest) => {
      watchDismissal(
        element,
        () => {
          latest()();
        },
        signal,
      );
    },
    modal,
  );

  useFieldAnnouncementsIn(dialog, modal);

  return dialog;
}

export function Sheet({
  modal,
  titleId,
  nav,
  children,
}: Readonly<{ modal: boolean; titleId: string; nav: SheetNav; children: ReactNode }>) {
  const dialog = useSheet(nav.close, modal);

  const [host] = useState(() => document.createElement("div"));
  const attach = useCallback(
    (surface: HTMLElement | null) => {
      if (surface === null || host.parentElement === surface) return;
      if (host.isConnected && "moveBefore" in surface) {
        surface.moveBefore(host, surface.firstChild);
      } else {
        surface.prepend(host);
      }
    },
    [host],
  );
  return (
    <div className="reader-surface">
      <div className="reader-surface" ref={modal ? undefined : attach} />
      <dialog ref={dialog} className="sheet" aria-labelledby={modal ? titleId : undefined}>
        <div className="reader-surface" ref={modal ? attach : undefined} />
        {modal ? (
          <>
            <SideButton side="previous" enabled={nav.steps.previous} step={nav.step} />
            <SideButton side="next" enabled={nav.steps.next} step={nav.step} />
          </>
        ) : null}
      </dialog>
      {createPortal(children, host)}
    </div>
  );
}
