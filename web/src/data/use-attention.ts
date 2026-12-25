import { useEffect } from "react";
import type { RefObject } from "react";

import { revealInPane } from "../base/reveal.ts";

export type Attention = Readonly<{ id: number; focus: boolean }> | null;

export function useAttention(
  row: RefObject<HTMLElement | null>,
  link: RefObject<HTMLAnchorElement | null>,
  attention: Attention,
  attended: () => void,
) {
  useEffect(() => {
    const element = row.current;

    if (attention !== null && element !== null) {
      const reveal = (): void => {
        revealInPane(element);
      };

      reveal();

      if (attention.focus) {
        link.current?.focus({ preventScroll: true });
      }

      void document.fonts.ready.then(reveal);
      attended();
    }
  }, [attended, attention, link, row]);
}
