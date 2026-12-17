import { OpenAPIHono } from "@hono/zod-openapi";

import { reasonsOf } from "../core/contract/zod-reasons.ts";
import type { Ports } from "../core/kernel/ports.ts";
import type { LogRecovery } from "../features/access/core/log-recovery.ts";
import { access, unrouted, withPorts } from "./access.ts";
import { describeDerivedRefusals } from "./derived-refusals.ts";
import { registerMcpRoute } from "./mcp-route.ts";
import { refusingMethods } from "./method-refusals.ts";
import { verifyPolicies } from "./policy-check.ts";
import { answerFailure, notFound } from "./refusals.ts";
import { registerRoutes } from "./routes.ts";
import { servedDocument } from "./served-document.ts";

export function createApp(ports: Ports, logRecovery: LogRecovery | null = null): OpenAPIHono {
  const app = new OpenAPIHono({
    defaultHook: (result, c) =>
      result.success ? undefined : c.json({ error: reasonsOf(result.error) }, 400),
  });

  app.use("/*", withPorts(ports));

  registerRoutes(app, ports, logRecovery);

  describeDerivedRefusals(app);

  registerMcpRoute(app, ports);

  let document: string | undefined;

  app.get("/api/openapi.json", access("read", { demoRead: true }), (c) => {
    document ??= servedDocument(app, ports.config.demoMode);

    return c.body(document, 200, { "content-type": "application/json" });
  });

  const refusing = refusingMethods(app);

  app.all("/api/*", unrouted(app), refusing, notFound);

  app.all("/*", access("self", { demoRead: true }), refusing);

  app.onError(answerFailure);

  verifyPolicies(app);

  return app;
}
