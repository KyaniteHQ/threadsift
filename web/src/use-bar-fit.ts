import { useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import { fitBar } from "./bar-fit.ts";
import type { BarSteps } from "./bar-fit.ts";

function fitWatch(
  bar: HTMLElement,
  steps: BarSteps,
  placed: (hintShown: boolean) => void,
): () => void {
  let shown = fitBar(bar, steps).hint;
  placed(shown);

  const refit = (): void => {
    const next = fitBar(bar, steps).hint;

    if (next === shown) return;

    shown = next;
    flushSync(() => {
      placed(next);
    });
  };

  const observer = new ResizeObserver(refit);
  observer.observe(bar);
  document.fonts.addEventListener("loadingdone", refit);

  return () => {
    observer.disconnect();
    document.fonts.removeEventListener("loadingdone", refit);
    if (shown) placed(false);
  };
}

export function useBarFit(
  bar: RefObject<HTMLElement | null>,
  steps: BarSteps,
  signature: string,
  placed: (hintShown: boolean) => void,
): void {
  const fit = useMemo(() => ({ steps, signature }), [steps, signature]);

  useLayoutEffect(
    () => (bar.current === null ? undefined : fitWatch(bar.current, fit.steps, placed)),
    [bar, fit, placed],
  );
}
