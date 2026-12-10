import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { TIME_LEFT } from "./access-text.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";
import { useLatest } from "./use-latest.ts";

const STEP_MS = 15_000;
const MINUTE_MS = 60_000;
const WARNING_MS = 2 * MINUTE_MS;

export type Countdown =
  | { readonly phase: "running" | "warning"; readonly text: string }
  | { readonly phase: "ended" };

export interface CountdownWords {
  readonly running: string;
  readonly warning: string;
}

function stepLeft(endsAt: number): number {
  return Math.max(0, Math.ceil((endsAt - Date.now()) / STEP_MS) * STEP_MS);
}

function watch(endsAt: number, changed: () => void): () => void {
  let timer = 0;
  const tick = () => {
    window.clearTimeout(timer);
    changed();
    const left = endsAt - Date.now();
    if (left > 0) timer = window.setTimeout(tick, left % STEP_MS || STEP_MS);
  };

  tick();
  document.addEventListener("visibilitychange", tick);

  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

function countdownOf(left: number, words: Readonly<CountdownWords>): Countdown {
  if (left === 0) return { phase: "ended" };

  const phase = left <= WARNING_MS ? "warning" : "running";
  const time =
    left <= MINUTE_MS
      ? TIME_LEFT.underMinute
      : plural(Math.floor(left / MINUTE_MS), TIME_LEFT.oneMinute, TIME_LEFT.minutes);

  return { phase, text: filled(words[phase], { left: time }) };
}

export function timeLeftText(endsAt: number, words: Readonly<CountdownWords>): string {
  const countdown = countdownOf(stepLeft(endsAt), words);

  return countdown.phase === "ended" ? "" : countdown.text;
}

function useWarningVoice(countdown: Countdown | null) {
  const announce = useContext(FieldVoiceContext)?.announce;
  const latest = useLatest(countdown?.phase === "warning" ? countdown.text : "");
  const phase = countdown?.phase;
  const before = useRef(phase);

  useEffect(() => {
    if (phase === "warning" && before.current === "running") announce?.(latest.current);
    before.current = phase;
  }, [announce, latest, phase]);
}

export function useCountdown(
  endsAt: number | null,
  words: Readonly<CountdownWords>,
): Countdown | null {
  const subscribe = useCallback(
    (changed: () => void) => (endsAt === null ? NOTHING : watch(endsAt, changed)),
    [endsAt],
  );
  const left = useSyncExternalStore(subscribe, () => (endsAt === null ? 0 : stepLeft(endsAt)));
  const countdown = endsAt === null ? null : countdownOf(left, words);
  useWarningVoice(countdown);

  return countdown;
}
