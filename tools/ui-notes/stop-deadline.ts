import { setTimeout as delay } from "node:timers/promises";

import type { Resources } from "../readme-images/resources.ts";

const STOP_MS = 5000;

export interface Stoppable {
  readonly stop: () => Promise<void>;
}

async function within(release: () => Promise<void>): Promise<void> {
  const timer = new AbortController();

  try {
    await Promise.race([release(), delay(STOP_MS, undefined, { signal: timer.signal })]);
  } finally {
    timer.abort();
  }
}

export function withStopDeadline(held: Resources): Resources {
  return {
    own: (resource, release) => held.own(resource, (owned) => within(() => release(owned))),
    releaseAll: held.releaseAll,
  };
}
