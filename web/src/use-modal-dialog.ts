import { type RefObject, useEffectEvent, useLayoutEffect } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";

type Wire<Latest> = (dialog: HTMLElement, signal: AbortSignal, latest: () => Latest) => void;

export function useModalDialog<Latest>(
  dialog: RefObject<HTMLDialogElement | null>,
  latest: Latest,
  wire: Wire<Latest>,
  modal = true,
): void {
  const readLatest = useEffectEvent(() => latest);
  const wireListeners = useEffectEvent(wire);

  useLayoutEffect(() => {
    const element = dialog.current;
    const listeners = new AbortController();

    if (element === null) return NOTHING;

    if (!modal) {
      if (element.matches(":modal")) element.close();
      element.setAttribute("open", "");
      return NOTHING;
    }

    if (!element.matches(":modal")) {
      element.removeAttribute("open");
      element.showModal();
    }
    wireListeners(element, listeners.signal, readLatest);

    return () => {
      listeners.abort();
    };
  }, [dialog, modal]);
}
