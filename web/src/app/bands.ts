import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pixelsOf, remsOf } from "../base/css-length.ts";

const DEFAULT_REM = 16;

const BANDS = ["phone", "narrow", "single", "medium", "wide"] as const;

function readBreakpoints(): Array<number> | null {
  const style = getComputedStyle(document.documentElement);
  const rem = Math.max(pixelsOf(style.fontSize) ?? 0, DEFAULT_REM);

  const widths = BANDS.map(
    (band) => (remsOf(style.getPropertyValue(`--bp-${band}`).trim()) ?? 0) * rem,
  );

  return widths.every((width) => width > 0) ? widths : null;
}

function bandsOf(width: number, limits: ReadonlyArray<number> | null): Array<string> {
  return limits === null ? [] : BANDS.filter((_band, index) => width < (limits[index] ?? 0));
}

export function useBands(root: RefObject<HTMLElement | null>): Array<string> {
  const [bands, setBands] = useState<Array<string>>([]);
  useLayoutEffect(() => {
    const element = root.current;

    if (element === null) return NOTHING;

    let limits = readBreakpoints();

    const measure = (): void => {
      const next = bandsOf(element.clientWidth, limits);
      setBands((previous) => (previous.join(" ") === next.join(" ") ? previous : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    const remeasure = (): void => {
      limits = readBreakpoints();
      measure();
    };

    window.addEventListener("load", remeasure);
    document.addEventListener("visibilitychange", remeasure);

    return () => {
      observer.disconnect();
      window.removeEventListener("load", remeasure);
      document.removeEventListener("visibilitychange", remeasure);
    };
  }, [root]);

  return bands;
}
