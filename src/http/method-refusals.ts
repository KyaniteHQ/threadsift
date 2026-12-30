import type { OpenAPIHono } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import { methodNotAllowed } from "hono/method-not-allowed";

import { notAllowed } from "./refusals.ts";

export function refusingMethods(app: OpenAPIHono): MiddlewareHandler {
  return methodNotAllowed({ app, onMethodNotAllowed: notAllowed });
}
