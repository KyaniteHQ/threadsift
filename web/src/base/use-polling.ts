import { useEffect, useEffectEvent, useRef } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { POLL_MS } from "./poll-interval.ts";

export function usePolling<Result>(
  active: boolean,
  poll: (signal: AbortSignal) => Promise<Result>,
  intervalMs = POLL_MS,
): void {
  const pollNow = useEffectEvent(poll);
  const reading = useRef(false);

  useEffect(() => {
    if (!active) return NOTHING;

    let timer = 0;
    const controller = new AbortController();
    const settled = (): void => {
      reading.current = false;
    };
    const tick = (): void => {
      if (document.hidden || reading.current) return;

      reading.current = true;
      void pollNow(controller.signal).then(settled, settled);
    };

    const schedule = (): void => {
      window.clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(tick, intervalMs);
    };

    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [active, intervalMs]);
}

export function useVisibleAgain(reread: () => void): void {
  useEffect(() => {
    const visible = (): void => {
      if (!document.hidden) reread();
    };

    document.addEventListener("visibilitychange", visible);

    return () => {
      document.removeEventListener("visibilitychange", visible);
    };
  }, [reread]);
}
