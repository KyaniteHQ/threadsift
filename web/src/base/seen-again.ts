import { useEffect } from "react";

import { DAY_MS } from "../../../src/core/contract/time-units.ts";

const isVisible = (): boolean => document.visibilityState === "visible";

export function whenSeenAgain(run: () => void): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  let away = !isVisible();
  const left = (): void => {
    away = true;
  };
  const seen = (): void => {
    if (!away || !isVisible()) return;

    away = false;
    run();
  };

  window.addEventListener("blur", left, { signal });
  window.addEventListener("focus", seen, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (isVisible()) seen();
      else left();
    },
    { signal },
  );

  return () => {
    listening.abort();
  };
}

export function whenSeenOrNewDay(run: () => void, untilNextDay: () => number): () => void {
  let timer: number;
  const nextDay = (): void => {
    if (isVisible()) run();
    timer = window.setTimeout(nextDay, untilNextDay());
  };
  const stop = whenSeenAgain(run);

  timer = window.setTimeout(nextDay, untilNextDay());

  return () => {
    window.clearTimeout(timer);
    stop();
  };
}

const untilNextUtcDay = (): number => DAY_MS - (Date.now() % DAY_MS);

export function useReadAgain(read: () => void): void {
  useEffect(() => whenSeenOrNewDay(read, untilNextUtcDay), [read]);
}
