import type { OpenAPIHono } from "@hono/zod-openapi";

import { keptUntilRejected } from "../core/kernel/kept-promise.ts";
import type { Ports } from "../core/kernel/ports.ts";
import { access, ownCheck } from "./access.ts";
import { MCP_PATH } from "./document-path.ts";
import { mcpGate } from "./mcp-gate.ts";
import type { McpHandler } from "./mcp-handler.ts";

export function registerMcpRoute(app: OpenAPIHono, ports: Ports): void {
  const kept = keptUntilRejected<McpHandler>(async () => {
    const { mcpHandler } = await import("./mcp-handler.ts");

    return mcpHandler(ports);
  });

  app.all(MCP_PATH, ownCheck(mcpGate(ports)), access("self"), async (c) => {
    const handler = await kept.get();

    return handler.fetch(c.req.raw, { authInfo: c.get("caller") });
  });
}
