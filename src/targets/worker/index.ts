import type handlers from "./handlers.ts";
import type { Env } from "./ports.ts";

export default {
  fetch: async (request: Request, env: Env) =>
    (await import("./handlers.ts")).default.fetch(request, env),
  queue: async (batch: Parameters<typeof handlers.queue>[0], env: Env) =>
    (await import("./handlers.ts")).default.queue(batch, env),
  scheduled: async (controller: Parameters<typeof handlers.scheduled>[0], env: Env) =>
    (await import("./handlers.ts")).default.scheduled(controller, env),
};
