import { z } from "zod";

import type { Instance } from "./instance.ts";

export function releaseClaim(instance: Instance, task: string): void {
  instance.database.exec("delete from scheduled_runs where task = ?", task);
}

export function holdClaim(instance: Instance, task: string, at = Date.now()): void {
  instance.database.exec(
    "insert or replace into scheduled_runs (task, last_run_at) values (?, ?)",
    task,
    at,
  );
}

export async function nextSweep(instance: Instance): Promise<void> {
  releaseClaim(instance, "sweep");
  await instance.tick();
}

const RunSchema = z.object({ last_run_at: z.number() });

export const claims = (instance: Instance, task: string) =>
  instance.database.rows(RunSchema, "select last_run_at from scheduled_runs where task = ?", task);
