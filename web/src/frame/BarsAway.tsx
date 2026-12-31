import { useEffect } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { clamp } from "../base/clamp.ts";

const AWAY = "data-bars-away";
const NEAR_TOP = 64;

export function BarsAway({ frame }: Readonly<{ frame: RefObject<HTMLElement | null> }>) {
  useEffect(() => {
    const element = frame.current;

    if (element === null) return NOTHING;

    const places = new WeakMap<HTMLElement, number>();
    const scrolled = ({ target }: Event): void => {
      if (!(target instanceof HTMLElement) || target.parentElement !== element) return;

      const place = clamp(target.scrollTop, 0, target.scrollHeight - target.clientHeight);
      const before = places.get(target);

      places.set(target, place);

      if (before === undefined || place === before) return;

      element.toggleAttribute(AWAY, place > before && place > NEAR_TOP);
    };

    const pages = new MutationObserver(() => {
      element.removeAttribute(AWAY);
    });

    pages.observe(element, { childList: true });
    element.addEventListener("scroll", scrolled, { capture: true, passive: true });

    return () => {
      pages.disconnect();
      element.removeEventListener("scroll", scrolled, { capture: true });
      element.removeAttribute(AWAY);
    };
  }, [frame]);

  return null;
}
