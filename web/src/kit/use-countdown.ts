import { useCallback, useSyncExternalStore } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import { TIME_LEFT } from "../base/access-text.ts";
import type { Deadline } from "../base/clock-deadline.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";

const STEP_MS = 15_000;
const WARNING_MS = 2 * MINUTE_MS;
const NOT_KNOWN = -1;

export type Countdown =
  | { readonly phase: "running" | "warning" | "unknown"; readonly text: string }
  | { readonly phase: "ended" };

export interface CountdownWords {
  readonly running: string;
  readonly warning: string;
  readonly unknown: string;
}

function stepLeft(deadline: Deadline): number {
  const left = deadline.left();

  return left === null ? NOT_KNOWN : Math.ceil(left / STEP_MS) * STEP_MS;
}

function watch(deadline: Deadline, changed: () => void): () => void {
  let timer = 0;
  const tick = () => {
    window.clearTimeout(timer);
    changed();
    const left = deadline.left();
    if (left !== null && left > 0) timer = window.setTimeout(tick, left % STEP_MS || STEP_MS);
  };

  tick();
  document.addEventListener("visibilitychange", tick);

  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

function countdownOf(left: number, words: Readonly<CountdownWords>): Countdown {
  if (left === NOT_KNOWN) return { phase: "unknown", text: words.unknown };

  if (left === 0) return { phase: "ended" };

  const phase = left <= WARNING_MS ? "warning" : "running";
  const time =
    left <= MINUTE_MS
      ? TIME_LEFT.underMinute
      : plural(Math.floor(left / MINUTE_MS), TIME_LEFT.oneMinute, TIME_LEFT.minutes);

  return { phase, text: filled(words[phase], { left: time }) };
}

export function useCountdown(
  deadline: Deadline | null,
  words: Readonly<CountdownWords>,
): Countdown | null {
  const subscribe = useCallback(
    (changed: () => void) => (deadline === null ? NOTHING : watch(deadline, changed)),
    [deadline],
  );
  const left = useSyncExternalStore(subscribe, () => (deadline === null ? 0 : stepLeft(deadline)));

  return deadline === null ? null : countdownOf(left, words);
}
