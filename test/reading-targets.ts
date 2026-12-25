import type { TestContext } from "vitest";

import { container } from "./reading-fixtures.ts";
import type { Target } from "./reading-fixtures.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

async function worker(t: TestContext): Promise<Target> {
  const { target, refresh } = await workerRestore(t);

  return { instance: target, refresh };
}

export const TARGETS = [container, worker] as const;
