export interface ElapsedDeadline {
  readonly passed: () => boolean;
}

export function elapsedDeadline(durationMs: number): ElapsedDeadline {
  const end = performance.now() + durationMs;

  return { passed: () => performance.now() >= end };
}

export function within(signal: AbortSignal | undefined, deadline: AbortSignal): AbortSignal {
  return signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
}
