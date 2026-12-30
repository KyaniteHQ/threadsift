import { OpenAPIHono } from "@hono/zod-openapi";
import { getPath } from "hono/utils/url";

import { reasonsOf } from "../core/contract/zod-reasons.ts";
import type { Ports } from "../core/kernel/ports.ts";
import type { LogRecovery } from "../features/access/core/log-recovery.ts";
import { access, unrouted, withPorts } from "./access.ts";
import { describeDerivedRefusals } from "./derived-refusals.ts";
import { refusingMethods } from "./method-refusals.ts";
import { verifyPolicies } from "./policy-check.ts";
import { answerFailure, notFound } from "./refusals.ts";
import { registerRoutes } from "./routes.ts";
import { servedDocument } from "./served-document.ts";

const API_V1 = "/api/v1";

const BOT_ADDRESSES: ReadonlyMap<string, string> = new Map(
  ["/items", "/items/batch", "/topics"].map((path) => [`/api${path}`, `${API_V1}${path}`]),
);

export function servedPath(request: Request): string {
  const path = getPath(request);

  return BOT_ADDRESSES.get(path) ?? path;
}

export function createApp(ports: Ports, logRecovery: LogRecovery | null = null): OpenAPIHono {
  const app = new OpenAPIHono({
    getPath: servedPath,
    defaultHook: (result, c) =>
      result.success ? undefined : c.json({ error: reasonsOf(result.error) }, 400),
  });

  app.use("/*", withPorts(ports));

  registerRoutes(app, ports, logRecovery);

  describeDerivedRefusals(app);

  let document: string | undefined;

  app.get(`${API_V1}/openapi.json`, access("read", { demoRead: true }), (c) => {
    document ??= servedDocument(app, ports.config.demoMode, `${API_V1}/`);

    return c.body(document, 200, { "content-type": "application/json" });
  });

  const refusing = refusingMethods(app);

  app.all("/api/*", unrouted(app), refusing, notFound);

  app.all("/*", access("self", { demoRead: true }), refusing);

  app.onError(answerFailure);

  verifyPolicies(app);

  return app;
}
