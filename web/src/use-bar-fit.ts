import { useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import { fitBar } from "./bar-fit.ts";
import type { BarSteps } from "./bar-fit.ts";

function fitWatch(bar: HTMLElement, steps: BarSteps): () => void {
  const refit = (): void => {
    fitBar(bar, steps);
  };

  refit();

  const observer = new ResizeObserver(refit);
  observer.observe(bar);
  document.fonts.addEventListener("loadingdone", refit);

  return () => {
    observer.disconnect();
    document.fonts.removeEventListener("loadingdone", refit);
  };
}

export function useBarFit(
  bar: RefObject<HTMLElement | null>,
  steps: BarSteps,
  signature: string,
): void {
  const fit = useMemo(() => ({ steps, signature }), [steps, signature]);

  useLayoutEffect(
    () => (bar.current === null ? undefined : fitWatch(bar.current, fit.steps)),
    [bar, fit],
  );
}
