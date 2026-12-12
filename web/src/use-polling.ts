import { useEffect, useEffectEvent, useRef } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { POLL_MS } from "./poll-interval.ts";

export function usePolling<Result>(
  active: boolean,
  poll: () => Promise<Result>,
  intervalMs = POLL_MS,
): void {
  const pollNow = useEffectEvent(poll);
  const reading = useRef(false);

  useEffect(() => {
    if (!active) return NOTHING;

    let timer = 0;
    const settled = (): void => {
      reading.current = false;
    };
    const tick = (): void => {
      if (document.hidden || reading.current) return;

      reading.current = true;
      void pollNow().then(settled, settled);
    };

    const schedule = (): void => {
      window.clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(tick, intervalMs);
    };

    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [active, intervalMs]);
}
