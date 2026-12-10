import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { knownLook, LookValuesSchema } from "../../../core/contract/look-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  jsonBody,
  jsonRequest,
  noContent,
} from "../../../http/openapi.ts";
import { readLook, writeLook } from "../core/instance-look.ts";

const OWNER = access("owner", { cache: "no-store" });
const look = {
  path: "/api/settings/look",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(LookValuesSchema, "The Instance's shared Look settings and Theme."),
  },
};

export function registerLookRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(createRoute({ ...look, method: "get" }), async (c) =>
    c.json(await readLook(ports), 200),
  );
  app.openapi(
    createRoute({
      ...look,
      method: "post",
      path: "/api/settings/look/initialize",
      request: { body: jsonRequest(LookValuesSchema) },
    }),
    async (c) => {
      await writeLook(ports, knownLook(c.req.valid("json")), true);
      return c.json(await readLook(ports), 200);
    },
  );
  app.openapi(
    createRoute({
      ...look,
      method: "patch",
      responses: { ...accessRefusals(OWNER), 204: noContent("The shared choices were saved.") },
      request: { body: jsonRequest(LookValuesSchema) },
    }),
    async (c) => {
      await writeLook(ports, knownLook(c.req.valid("json")), false);
      return c.body(null, 204);
    },
  );
}
