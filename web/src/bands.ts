import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { pixelsOf } from "./css-length.ts";

const BANDS = ["phone", "narrow", "medium", "wide"] as const;

function readBreakpoints(): Array<number> | null {
  const style = getComputedStyle(document.documentElement);

  const widths = BANDS.map((band) => pixelsOf(style.getPropertyValue(`--bp-${band}`).trim()) ?? 0);

  return widths.every((width) => width > 0) ? widths : null;
}

function bandsOf(width: number, limits: ReadonlyArray<number> | null): Array<string> {
  const under = limits === null ? [] : BANDS.filter((_band, index) => width < (limits[index] ?? 0));

  return [...under, "full"];
}

export function narrowAt(width: number): boolean {
  return bandsOf(width, readBreakpoints()).includes("narrow");
}

export function useBands(root: RefObject<HTMLElement | null>): Array<string> {
  const [bands, setBands] = useState(["full"]);
  useLayoutEffect(() => {
    const element = root.current;
    let limits = readBreakpoints();

    const measure = (): void => {
      if (element !== null) {
        const next = bandsOf(element.clientWidth, limits);
        setBands((previous) => (previous.join(" ") === next.join(" ") ? previous : next));
      }
    };

    measure();
    const observer = new ResizeObserver(measure);

    if (element !== null) {
      observer.observe(element);
    }

    const remeasure = (): void => {
      limits = readBreakpoints();
      measure();
    };

    window.addEventListener("load", remeasure);

    return () => {
      observer.disconnect();
      window.removeEventListener("load", remeasure);
    };
  }, [root]);

  return bands;
}
