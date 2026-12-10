import type { OpenAPIHono } from "@hono/zod-openapi";

import type { Ports } from "../core/kernel/ports.ts";
import { access, ownCheck } from "./access.ts";
import { MCP_PATH } from "./document-path.ts";
import { mcpGate } from "./mcp-gate.ts";
import type { mcpHandler } from "./mcp-handler.ts";

export function registerMcpRoute(app: OpenAPIHono, ports: Ports): void {
  let handler: Promise<ReturnType<typeof mcpHandler>> | undefined;

  app.all(MCP_PATH, ownCheck(mcpGate(ports)), access("self"), async (c) => {
    handler ??= import("./mcp-handler.ts").then(({ mcpHandler: load }) => load(ports));

    return (await handler).fetch(c.req.raw, { authInfo: c.get("caller") });
  });
}
