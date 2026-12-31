import type { TestContext } from "vitest";

import type { Target } from "./reading-fixtures.ts";
import { workerRestore } from "./restore-worker-fixtures.ts";

export async function worker(t: TestContext): Promise<Target> {
  const { target } = await workerRestore(t);

  return { instance: target };
}
