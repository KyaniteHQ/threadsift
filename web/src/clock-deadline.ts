const CLOCK_GAP_MS = 5000;

export interface Deadline {
  readonly left: () => number | null;
}

export const UNKNOWN_DEADLINE: Deadline = { left: () => null };

export function deadlineIn(ms: number): Deadline {
  const startedAt = performance.now();
  const wallAt = Date.now();
  let settled: number | null | undefined;

  return {
    left: () => {
      if (settled !== undefined) return settled;

      const elapsed = performance.now() - startedAt;
      if (Math.abs(Date.now() - wallAt - elapsed) > CLOCK_GAP_MS) {
        settled = null;
        return settled;
      }

      if (elapsed >= ms) settled = 0;

      return Math.max(0, ms - elapsed);
    },
  };
}
