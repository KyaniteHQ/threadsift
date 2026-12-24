import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export const pause = (ms: number) => delay(ms);

export async function until(done: () => boolean, waited = 0): Promise<void> {
  if (done()) return;

  assert.ok(waited < 3000, "the condition did not hold in time");
  await delay(5);

  return until(done, waited + 5);
}
