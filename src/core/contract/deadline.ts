export interface ElapsedDeadline {
  readonly startedAt: number;
  readonly passed: () => boolean;
}

export function elapsedDeadline(durationMs: number): ElapsedDeadline {
  const startedAt = performance.now();
  const end = startedAt + durationMs;

  return { startedAt, passed: () => performance.now() >= end };
}

export function within(signal: AbortSignal | undefined, deadline: AbortSignal): AbortSignal {
  return signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
}

export function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

const DEADLINE_TURNS = 32;

export function startDeadline(milliseconds: number, passed: () => void): () => void {
  const wait = (turnsLeft: number): ReturnType<typeof setTimeout> =>
    setTimeout(() => {
      if (turnsLeft === 1) passed();
      else timer = wait(turnsLeft - 1);
    }, milliseconds / DEADLINE_TURNS);

  let timer = wait(DEADLINE_TURNS);

  return () => {
    clearTimeout(timer);
  };
}
