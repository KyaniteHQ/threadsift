import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";

export function useJumpMenu(nav: RefObject<HTMLElement | null>) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const toggle = useCallback(() => {
    setOpen((now) => !now);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return NOTHING;

    const controller = new AbortController();
    const { signal } = controller;

    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node) || nav.current?.contains(event.target) !== true)
          close();
      },
      { capture: true, signal },
    );

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;

        close();
        button.current?.focus();
      },
      { signal },
    );

    return () => {
      controller.abort();
    };
  }, [open, nav, close]);

  return { button, open, toggle, close };
}
