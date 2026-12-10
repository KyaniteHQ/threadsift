import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";

const outside = (nav: RefObject<HTMLElement | null>, target: EventTarget | null): boolean =>
  !(target instanceof Node) || nav.current?.contains(target) !== true;

function useDismiss(
  open: boolean,
  nav: RefObject<HTMLElement | null>,
  button: RefObject<HTMLButtonElement | null>,
  close: () => void,
): void {
  useEffect(() => {
    if (!open) return NOTHING;

    const controller = new AbortController();
    const { signal } = controller;
    const hidden = new ResizeObserver(() => {
      if (button.current?.getClientRects().length === 0) close();
    });

    if (button.current !== null) hidden.observe(button.current);

    const closeOutside = (event: Readonly<Event>): void => {
      if (outside(nav, event.target)) close();
    };

    document.addEventListener("pointerdown", closeOutside, { capture: true, signal });
    document.addEventListener("focusin", closeOutside, { signal });

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;

        close();
        if (!outside(nav, document.activeElement)) button.current?.focus();
      },
      { signal },
    );

    return () => {
      hidden.disconnect();
      controller.abort();
    };
  }, [open, nav, button, close]);
}

export function useJumpMenu(nav: RefObject<HTMLElement | null>) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  useDismiss(open, nav, button, close);

  return { button, open, toggle, close };
}
