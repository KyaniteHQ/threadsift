import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pixelsOf } from "../base/css-length.ts";

const COMPACT = "data-compact";
const TOLERANCE = 0.5;

function overflows(bar: HTMLElement): boolean {
  const last = bar.lastElementChild;

  if (last === null) return false;

  const style = getComputedStyle(bar);
  const room = bar.getBoundingClientRect().right - (pixelsOf(style.paddingRight) ?? 0);

  return last.getBoundingClientRect().right > room + TOLERANCE;
}

export function useCompactMasthead(bar: RefObject<HTMLElement | null>, forced: boolean): boolean {
  const [compact, setCompact] = useState(forced);

  useLayoutEffect(() => {
    const element = bar.current;

    if (element === null || forced) return NOTHING;

    const fit = (): void => {
      element.removeAttribute(COMPACT);

      const tooWide = overflows(element);

      if (tooWide) element.setAttribute(COMPACT, "");

      setCompact(tooWide);
    };

    fit();

    const resizes = new ResizeObserver(fit);
    const looks = new MutationObserver(fit);
    const stop = new AbortController();

    resizes.observe(element);

    for (const child of element.children) resizes.observe(child);

    const root = element.closest(".app");

    if (root !== null) looks.observe(root, { attributes: true });

    document.fonts.addEventListener("loadingdone", fit, { signal: stop.signal });

    return () => {
      stop.abort();
      resizes.disconnect();
      looks.disconnect();
    };
  }, [bar, forced]);

  return forced || compact;
}
