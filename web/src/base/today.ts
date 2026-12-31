import { useSyncExternalStore } from "react";

import { createListeners } from "./listeners.ts";
import { isSameDay } from "./saved-label.ts";
import { whenSeenAgain } from "./seen-again.ts";

const listeners = createListeners();
let watching = 0;
let stop = (): void => {};
let day = Date.now();

function today(): number {
  const now = Date.now();

  if (!isSameDay(day, now)) day = now;

  return day;
}

function untilMidnight(): number {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

function watch(): () => void {
  let timer: number;
  const nextDay = (): void => {
    listeners.tell();
    timer = window.setTimeout(nextDay, untilMidnight());
  };
  const stopSeeing = whenSeenAgain(listeners.tell);

  timer = window.setTimeout(nextDay, untilMidnight());

  return () => {
    window.clearTimeout(timer);
    stopSeeing();
  };
}

function subscribe(changed: () => void): () => void {
  const leave = listeners.subscribe(changed);

  watching += 1;
  if (watching === 1) stop = watch();

  return () => {
    leave();
    watching -= 1;
    if (watching === 0) stop();
  };
}

export const useToday = (): number => useSyncExternalStore(subscribe, today);
