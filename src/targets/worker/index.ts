import type { JobBatch, ScheduledController } from "./handlers.ts";
import type { Env } from "./ports.ts";

const loaded = () => import("./handlers.ts");

export default {
  fetch: async (request: Request, env: Env) => (await loaded()).default.fetch(request, env),
  queue: async (batch: JobBatch, env: Env) => (await loaded()).default.queue(batch, env),
  scheduled: async (controller: ScheduledController, env: Env) =>
    (await loaded()).default.scheduled(controller, env),
};
