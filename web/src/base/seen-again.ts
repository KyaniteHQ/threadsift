import { useEffect } from "react";

import { DAY_MS } from "../../../src/core/contract/time-units.ts";

export function whenSeenAgain(run: () => void): () => void {
  const seen = (): void => {
    if (document.visibilityState === "visible") run();
  };

  window.addEventListener("focus", seen);
  document.addEventListener("visibilitychange", seen);

  return () => {
    window.removeEventListener("focus", seen);
    document.removeEventListener("visibilitychange", seen);
  };
}

const untilNextUtcDay = (): number => DAY_MS - (Date.now() % DAY_MS);

export function useReadAgain(read: () => void): void {
  useEffect(() => {
    let timer: number;
    const nextDay = (): void => {
      if (document.visibilityState === "visible") read();
      timer = window.setTimeout(nextDay, untilNextUtcDay());
    };
    const stop = whenSeenAgain(read);

    timer = window.setTimeout(nextDay, untilNextUtcDay());

    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [read]);
}
