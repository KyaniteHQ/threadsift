import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import {
  GithubSaveResponseSchema,
  GithubSettingsViewSchema,
  GithubTokenInputSchema,
  GithubVerifyResultSchema,
} from "../../../core/contract/github-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { jsonBody, jsonRequest, accessNote, accessRefusals } from "../../../http/openapi.ts";
import {
  readGithubSettings,
  removeGithubToken,
  saveGithubToken,
  verifyGithubToken,
} from "../core/github-token.ts";

const OWNER = access("owner");

const readRoute = createRoute({
  method: "get",
  path: "/api/settings/github",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GithubSettingsViewSchema,
      "The state of the GitHub token: `no-sealing-key` when the Instance has no usable sealing key, `none`, `saved`, or `unreadable` when the sealing key does not open the saved token. No token is returned.",
    ),
  },
});

const saveRoute = createRoute({
  method: "put",
  path: "/api/settings/github",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(GithubTokenInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GithubSaveResponseSchema,
      "The settings after the token is saved or replaced, or a safe refusal when the Instance has no usable sealing key. A saved token that cannot be read does not block a replacement.",
    ),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/api/settings/github",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GithubSettingsViewSchema,
      "The settings after the token is removed. Removing when none is saved, or when the saved one is unreadable, also succeeds.",
    ),
  },
});

const verifyRoute = createRoute({
  method: "post",
  path: "/api/settings/github/verify",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      GithubVerifyResultSchema,
      "The hourly limit and what is left, or a safe refusal. GitHub's own 401 is a refusal inside this 200, so it never signs the owner out.",
    ),
  },
});

export function registerGithubRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => c.json(await readGithubSettings(ports), 200));
  app.openapi(saveRoute, async (c) =>
    c.json(await saveGithubToken(ports, c.req.valid("json")), 200),
  );
  app.openapi(removeRoute, async (c) => c.json(await removeGithubToken(ports), 200));
  app.openapi(verifyRoute, async (c) =>
    c.json(await verifyGithubToken(ports, c.req.raw.signal), 200),
  );
}
