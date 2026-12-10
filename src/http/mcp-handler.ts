import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";

import type { Ports } from "../core/kernel/ports.ts";
import { registerAddTool } from "./mcp-add-tool.ts";
import { McpExtraSchema } from "./mcp-gate.ts";
import { registerReadTools } from "./mcp-read-tools.ts";

export type McpHandler = ReturnType<typeof createMcpHandler>;

export function mcpHandler(ports: Ports): McpHandler {
  return createMcpHandler(({ authInfo }) => {
    const { tokenId } = McpExtraSchema.parse(authInfo?.extra);
    const server = new McpServer({ name: "threadsift", version: "1" });

    registerReadTools(server, ports);
    registerAddTool(server, ports, tokenId);

    return server;
  });
}
