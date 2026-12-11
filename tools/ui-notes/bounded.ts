import { setTimeout as delay } from "node:timers/promises";

export const STOP_MS = 5000;

export async function bounded(ms: number, work: () => Promise<void>): Promise<void> {
  const timer = new AbortController();

  try {
    await Promise.race([work(), delay(ms, undefined, { signal: timer.signal })]);
  } finally {
    timer.abort();
  }
}
