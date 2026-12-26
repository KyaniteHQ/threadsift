import { setTimeout as delay } from "node:timers/promises";

import type { Resources } from "../sample-instance/resources.ts";

const STOP_MS = 5000;

export interface Stoppable {
  readonly stop: () => Promise<void>;
}

async function within(release: () => Promise<void>): Promise<void> {
  const timer = new AbortController();
  const expired = delay(STOP_MS, undefined, { signal: timer.signal }).then(() => {
    throw new Error(`did not stop within ${String(STOP_MS / 1000)} s`);
  });

  try {
    await Promise.race([release(), expired]);
  } finally {
    timer.abort();
  }
}

export function withStopDeadline(held: Resources): Resources {
  return {
    own: (resource, label, release) =>
      held.own(resource, label, (owned) => within(() => release(owned))),
    releaseAll: held.releaseAll,
  };
}
