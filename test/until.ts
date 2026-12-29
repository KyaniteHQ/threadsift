import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function until(
  done: () => boolean,
  what = "the condition",
  leftMs = 3000,
  everyMs = 5,
): Promise<void> {
  if (done()) return;

  assert.ok(leftMs > 0, `${what} did not hold in time`);
  await delay(everyMs);

  return until(done, what, leftMs - everyMs, everyMs);
}
